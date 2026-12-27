import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from .brain import Brain
from .journal import Journal
from .recovery import audit, backup, restore
from .slack import _message
from .slack.test_slack import BOT, CHANNEL, EVENT, PAYLOAD, TEAM
from .test_team import M
from .work import Ledger, command, enqueue, handle


class Flow(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.j = Journal(self.root, M.team, M.channel)
        self.j.receive(M)
        self.b = Brain(self.j)
        self.w = Ledger(self.j)
        self.v = self.j.export()

    def msg(self, n, body):
        return replace(M, ts=f"123456789{n}.000001", text=body)

    def test_review(self):
        """TEAM-FLOW-03 human review gates cross-thread artifacts."""
        key = self.w.create(M, "research", "조사 증거")
        self.assertEqual(key, self.w.create(M, "research", "조사 증거"))
        self.assertFalse(self.w.active())
        with self.assertRaises(ValueError):
            self.w.transition(self.msg(1, ""), key, "승인")
        for n, status in enumerate(["검토", "승인"], 1):
            self.w.transition(self.msg(n, ""), key, status)
        self.assertEqual(self.w.active()[0].text, "조사 증거")
        self.assertFalse(self.w.active(self.msg(1, "").ts))
        self.w.transition(self.msg(3, ""), key, "대체")
        self.assertFalse(self.w.active())
        self.assertTrue(self.w.active(self.msg(2, "").ts))
        with self.assertRaises(ValueError):
            self.w.transition(self.msg(4, ""), key, "승인")
        self.j.archive(self.msg(4, "[질문] 상담 | 언제?"))
        self.w.project(self.j.materials()[0], [])
        self.assertIn("언제?", (self.v / "Briefing.md").read_text())
        self.j.archive(self.msg(5, "[해결] 상담 | 오늘"))
        self.w.project(self.j.materials()[0], [])
        self.assertNotIn("언제?", (self.v / "Briefing.md").read_text())

    def test_commands(self):
        """TEAM-FLOW-07 explicit registration, routing and durable job."""
        ids = {"U123": "research"}
        self.assertFalse(command(M, ids))
        self.assertEqual(command(replace(M, text="<@U123> 경쟁사 심층 리서치해줘"), ids)[0], "deep")
        self.assertFalse(command(replace(M, text="그냥 https://example.com"), ids))
        event = dict(EVENT, subtype="file_share", files=[{"id": "F123"}])
        self.assertIsNone(_message(dict(PAYLOAD, event=event), TEAM, CHANNEL, BOT))
        m = _message(dict(PAYLOAD, event=dict(event, text="[등록]")), TEAM, CHANNEL, BOT)
        self.assertEqual(command(m, ids), ("file", "F123"))
        self.assertTrue(enqueue(self.j, M, ("deep", "공개 주제")))
        self.assertFalse(enqueue(self.j, M, ("deep", "공개 주제")))
        self.assertIsNone(self.j.pending())
        self.assertEqual(self.w.pending()[0].ts, M.ts)
        post = Mock()
        with patch("team.inquiry.run", return_value="근거" * 2600):
            handle(self.b, M, ("deep", "공개 주제"), post, "")
            handle(self.b, M, ("deep", "공개 주제"), post, "")
        self.assertIsNone(self.w.pending())
        post.assert_called_once()
        self.assertIn("근거" * 2600, post.call_args.args[-1])
        self.assertFalse(self.w.active())

    def test_backup(self):
        """TEAM-FLOW-05 snapshots restore elsewhere and reject corruption."""
        (self.v / "note.md").write_text("근거")
        (self.v / ".env").write_text("secret")
        snap = backup(self.j, self.root / "snap")
        self.assertFalse((snap / "Brain/.env").exists())
        dest = self.root / "restored"
        restore(snap, dest)
        self.assertEqual((dest / "Brain/note.md").read_text(), "근거")
        with self.assertRaises(ValueError):
            restore(snap, dest)
        (snap / "Brain/note.md").write_text("bad")
        with self.assertRaises(ValueError):
            restore(snap, self.root / "again")
        self.assertFalse((self.root / "again").exists())
        self.assertTrue(audit(self.b)["issues"])

    def test_private(self):
        """TEAM-FLOW-07 retrospective and offline queries must stay offline."""
        for q in (
            "지난 조사 결과 요약해줘",
            "외부 검색 금지, 이 자료로 비교해줘",
            "검색하지 말고 기존 보고서 조사해줘",
            "내부 자료로만 분석해줘",
            "지난번에 조사한 내용 다시 정리해줘",
        ):
            self.assertIsNone(command(replace(M, text="<@U123> " + q), {"U123": "research"}), q)

    def test_revoke_memory(self):
        """TEAM-FLOW-03 no stale result in thread, role history, digest, approved index."""
        from .work import digest
        from .attention import Context

        self.j.finish(M, "[리서치 · 검토안] UNIQUE_REVIEW")
        key = self.w.create(M, "research", "UNIQUE_REVIEW")
        for n, status in enumerate(["검토", "승인"], 1):
            self.w.transition(self.msg(n, ""), key, status)
        self.assertIn("UNIQUE_REVIEW", self.b.lookup("UNIQUE_REVIEW"))
        self.w.transition(self.msg(3, ""), key, "대체")
        m = self.msg(4, "후속 질문")
        self.assertNotIn("UNIQUE_REVIEW", self.j.context(m))
        self.assertNotIn(
            "UNIQUE_REVIEW", Context(self.b, replace(m, thread=m.ts), "research").initial()
        )
        self.assertNotIn("UNIQUE_REVIEW", digest(self.j, m, lambda _, p: p))
        self.w.project(self.j.materials()[0], [])
        self.assertNotIn("UNIQUE_REVIEW", (self.v / "Briefing.md").read_text())
        self.assertIn("UNIQUE_REVIEW", self.b.lookup("UNIQUE_REVIEW", as_of=self.msg(2, "").ts))

    def test_maintenance_error(self):
        """TEAM-FLOW-05 snapshots survive a broken index."""
        from .commands import maintain

        with (
            patch("team.commands.sync_github"),
            patch("team.commands.Subscription"),
            patch.object(self.b, "refresh", side_effect=RuntimeError()),
            patch("team.commands.recovery.backup", return_value="saved") as save,
        ):
            with self.assertRaises(RuntimeError):
                maintain(self.b, "maintain")
            save.assert_called_once()

    def test_submit(self):
        """TEAM-FLOW-03 preserve the actual previous answer, including role and source."""
        from .work import execute

        self.j.finish(M, "[기획 · 검토안] 상담보고서 가설")
        m = self.msg(1, "[공유]")
        task = command(m, {})
        self.assertEqual(task, ("submit", ""))
        self.assertIn("상담보고서 가설", execute(self.b, m, task, "")[1])
        self.assertFalse(self.w.active())
        record = self.w.get(M.ts)
        self.assertEqual(record["origin"], M.source)
        self.assertEqual(record["role"], "product")
        self.assertRaises(ValueError, execute, self.b, replace(m, thread=m.ts), task, "")
        self.w.transition(self.msg(2, ""), record["id"], "반려")
        self.assertNotIn("상담보고서 가설", self.j.context(self.msg(3, "")))

    def test_empty(self):
        """TEAM-FLOW-05 fresh vault has all linked pages, manual notes preserved."""
        with patch.object(self.b.engine, "index", return_value={}):
            self.assertEqual(self.b.refresh(self.root)["broken_links"], [])
            (self.v / "project.md").write_text("기존 프로젝트")
            self.b.refresh(self.root)
            self.assertEqual((self.v / "project.md").read_text(), "기존 프로젝트")
