import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from .archive import Versions
from .brain import Brain
from .attention import Context as Evidence
from .inputs import figma, github
from .journal import Journal
from .test_team import M


class Case(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.j = Journal(self.root, M.team, M.channel)
        self.j.receive(M)
        self.j.finish(M, "[리서치 · 검토안] 저비용 방안")
        self.v = self.j.export()
        self.b = Brain(self.j)
        self.next = replace(M, ts="1234567891.000001", text="이대로 진행")


class Inputs(Case):
    def test_manual_footer(self):
        path = self.v / "00-Project/Goals.md"
        path.parent.mkdir()
        path.write_text("사람이 추가한 목표\n[[00-Project/Current-State|현재 상태]]\n")
        self.assertTrue(any("사람이 추가한 목표" in s.text for s in self.b.collect()))

    def test_unique(self):
        (self.v / "research-1.md").write_text("보고서")
        (self.v / "project.md").write_text("사업 목표")
        (self.v / "library").mkdir(exist_ok=True)
        (self.v / "library/linked.md").symlink_to(self.v / "project.md")
        self.j.sync(self.root)
        sources = self.b.collect()
        self.assertEqual(sum(s.text == "보고서" for s in sources), 1)
        self.assertEqual(sum(s.text == "사업 목표" for s in sources), 1)
        self.assertTrue(any(s.origin == M.source and s.kind == "slack" for s in sources))
        self.assertTrue(any(s.role == "research" and s.kind == "draft" for s in sources))
        self.assertEqual(self.b.collect(), sources)


class Context(Case):
    def test_live_decisions_and_backlog(self):
        for n, text in [(2, "이전"), (3, "최신"), (5, "미래")]:
            self.j.archive(replace(M, ts=f"1234567890.00000{n}", text=f"[결정] MVP | {text}"))
        query = replace(M, ts="1234567890.000004")
        self.j.archive(replace(M, ts="1234567890.0000015", text="문서 근거"))
        result = Evidence(self.b, query, "product").initial()
        self.assertIn("최신", result)
        self.assertNotIn("미래", result)
        self.assertNotIn("이전", result)
        self.assertIn("문서 근거", result)

    def test_live_tasks_in_dispatch(self):
        """TEAM-KNOWLEDGE-03 TEAM-KNOWLEDGE-05 refresh work before scheduled sync."""
        from .dispatch import dispatch

        for n, text in [
            (2, "[차단] 자료 | 승인 대기"),
            (3, "[완료] 자료 | 승인됨"),
            (4, "[할일] MVP | 확인 요청"),
        ]:
            self.j.archive(replace(M, ts=f"1234567890.00000{n}", text=text))
        self.b.model = Mock(side_effect=['{"roles":[],"web":false,"job":false}', "검토"])
        msg = replace(self.next, text="<@U01> 어떻게 됐어?")
        self.j.receive(msg)
        dispatch(self.b, msg, {"U01": "research"}, None)
        role, prompt = self.b.model.call_args.args
        self.assertEqual(role, "research")
        self.assertIn("승인됨", prompt)
        self.assertIn("확인 요청", prompt)
        self.assertNotIn("승인 대기", prompt)
        self.assertEqual(prompt.count("<@U01>"), 1)

    def test_followup_search(self):
        with patch.object(self.b.engine, "query", return_value=[]) as lookup:
            Evidence(self.b, self.next, "research").initial()
            self.assertIn(M.text, lookup.call_args.args[0])

    def test_thread(self):
        self.assertIn("저비용 방안", self.j.context(self.next))
        elsewhere = replace(self.next, thread=self.next.ts)
        self.assertNotIn("저비용 방안", self.j.context(elsewhere))
        self.assertNotIn("저비용 방안", self.j.context(M))
        self.assertIn("저비용 방안", Evidence(self.b, elsewhere, "research").initial())
        self.assertNotIn("저비용 방안", Evidence(self.b, elsewhere, "ux").initial())
        self.assertNotIn("저비용 방안", Evidence(self.b, M, "research").initial())
        with patch.object(self.b.engine, "query", return_value=[]) as lookup:
            Evidence(self.b, elsewhere, "ux").initial()
            self.assertIn("ux", lookup.call_args.args[0])


class History(Case):
    def test_restore(self):
        history = Versions(self.v)
        p = self.v / "내 문서.md"
        p.write_text("v1")
        (self.v / ".obsidian").mkdir()
        (self.v / ".obsidian/private.md").write_text("secret")
        (self.v / "slack.json").write_text("secret")
        first = history.save()
        self.assertEqual(first, history.save())
        p.write_text("v2")
        self.assertNotEqual(first, history.save())
        dest = self.root / "restore"
        history.restore(first, dest)
        self.assertEqual((dest / p.name).read_text(), "v1")
        self.assertEqual(p.read_text(), "v2")
        self.assertFalse((dest / ".obsidian").exists())
        self.assertFalse((dest / "slack.json").exists())
        with self.assertRaises(ValueError):
            history.restore("--help", dest)


class Adapters(Case):
    def test_read_only(self):
        endpoint = "https://github.com/hsg2510/Academy-AX/"
        issue = dict(
            number=1, title="제목", html_url=endpoint + "issues/1", state="open", body="내용"
        )
        commit = dict(sha="abc", html_url=endpoint + "commit/abc", commit=dict(message="추가"))
        rows = github(
            Mock(
                side_effect=[
                    dict(size=1),
                    [issue, dict(issue, number=2, pull_request={})],
                    [commit],
                ]
            )
        )
        self.assertEqual(len(rows), 3)
        with self.assertRaises(ValueError):
            github(
                Mock(side_effect=[dict(size=1), [dict(issue, html_url="https://bad.example")], []])
            )
        with self.assertRaises(ValueError):
            figma("../bad", "k")
        with self.assertRaises(ValueError):
            figma("ax", "")
        row = figma(
            "ax",
            "test",
            lambda *_: dict(name="테스트", document=dict(name="doc", children=[dict(name="홈")])),
        )
        self.assertIn("홈", row.text)


class Lifecycle(Case):
    def test_run(self):
        engine = Mock()
        engine.index.return_value = {"chunks": 1}
        engine.query.side_effect = RuntimeError()
        self.b.engine = engine
        snapshot = self.b.refresh(self.root)
        count = len(list((self.v / "raw").rglob("*.md")))
        self.assertIn("저비용 방안", (self.v / "08-Agent-Memory/Research/History.md").read_text())
        self.assertEqual(snapshot["revision"], self.b.refresh(self.root)["revision"])
        self.assertEqual(count, len(list((self.v / "raw").rglob("*.md"))))
        self.j.receive(self.next)
        self.j.finish(self.next, "")
        self.b.refresh(self.root)
        self.assertGreater(len(list((self.v / "raw").rglob("*.md"))), count)
        self.assertEqual(self.b.lookup("test"), "")
        self.assertTrue((self.v / "SCHEMA.md").is_file())
