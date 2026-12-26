import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path

from team.contracts import Message
from team.journal import Journal


class JournalTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.journal = Journal(self.root, "T1", "C1")
        self.m = Message("T1", "C1", "1234000000.000001", "1234000000.000001", "U2", "첫 질문")

    def test_restart_retry_and_duplicate_delivery(self):
        """TEAM-BRAIN-03 retry only unfinished work."""
        j = self.journal
        m = self.m
        with ThreadPoolExecutor(4) as pool:
            self.assertEqual(1, sum(pool.map(j.receive, [m] * 8)))
        second = replace(m, ts="1234000000.000002")
        self.assertTrue(j.receive(second))
        j = Journal(self.root, m.team, m.channel)
        self.assertEqual(m, j.pending())
        j.failed(m)
        self.assertEqual(second, j.pending())
        j.retry()
        self.assertEqual(m, j.pending())
        self.assertTrue(j.finish(m, "비서 초안"))
        self.assertFalse(j.finish(m, "중복"))
        j.failed(m)
        j.retry()
        self.assertFalse(j.receive(m))
        self.assertTrue(j.finish(second, ""))
        self.assertIsNone(Journal(self.root, m.team, m.channel).pending())
        path = j.export()
        self.assertIn("비서 초안", (path / "drafts.md").read_text())
        self.assertNotIn("비서 초안", (path / "messages.md").read_text())
        self.assertIn(m.source, (path / "messages.md").read_text())
        self.assertTrue((path / "index.md").exists())

    def test_isolated_status_and_source(self):
        """TEAM-BRAIN-04 preserve evidence, reject cross-channel inputs."""
        j = self.journal
        events = [
            "결정: 결제 제외",
            "[진행] 초안",
            "장애: 일정 지연",
            "완료: 가입",
            "제안: 체험",
            "결정할까요?",
        ]
        for i, event in enumerate(events):
            j.receive(replace(self.m, ts=f"1234000000.00000{i}", text=event))
        ask = replace(self.m, ts="1234000000.000006")
        j.receive(ask)
        j.receive(replace(self.m, ts="1234000000.000007", text="미래의 내용"))
        other = Journal(self.root, "T1", "C2")
        foreign = replace(ask, channel="C2")
        other.receive(foreign)
        self.assertNotIn(events[0], other.context(foreign))
        with self.assertRaises(ValueError):
            j.receive(foreign)
        with self.assertRaises(ValueError):
            j.context(foreign)
        context = j.context(ask)
        for tag in ("결정", "진행", "차단", "완료", "제안", "논의"):
            self.assertIn(f"[{tag}]", context)
        self.assertIn(self.m.source, context)
        self.assertNotIn("미래의 내용", context)
        self.assertNotIn(ask.text, context)

    def test_relevant_history_not_drowned_by_recent_noise(self):
        """TEAM-BRAIN-04 retrieve old related evidence and thread."""
        j = self.journal
        j.receive(replace(self.m, text="결제수단 선불카드", thread="1233999999.000002"))
        j.receive(replace(self.m, text="스레드 시작", ts="1234000000.000002"))
        for i in range(50):
            ts = f"1234000000.{i + 10:06d}"
            j.receive(replace(self.m, text="잡담" * 400, ts=ts, thread=ts))
        context = j.context(replace(self.m, text="결제수단", ts="1234000001.000000"))
        self.assertIn("선불카드", context)
        self.assertIn("스레드 시작", context)
        self.assertLessEqual(len(context), 16000)

    def test_docs_resync(self):
        """TEAM-BRAIN-04 changed, removed and linked files."""
        j = self.journal
        repo = self.root / "repo"
        docs = repo / "docs" / "specs"
        docs.mkdir(parents=True)
        spec = docs / "signup.md"
        spec.write_text("관련 없는 내용 " * 1000 + "첫 질문은 언제라도 가능")
        outside = self.root / "private.md"
        outside.write_text("첫 질문 개인내용")
        (docs / "secret.md").symlink_to(outside)
        (docs / "linked").symlink_to(self.root)
        j.sync(repo)
        context = j.context(self.m)
        self.assertIn("docs/specs/signup.md", context)
        self.assertIn("언제라도 가능", context)
        self.assertNotIn("개인내용", context)
        spec.write_text("첫 질문은 오후만 가능")
        j.sync(repo)
        self.assertIn("오후만 가능", j.context(self.m))
        self.assertNotIn("언제라도 가능", j.context(self.m))
        spec.unlink()
        j.sync(repo)
        self.assertNotIn("오후만 가능", j.context(self.m))


class Library(unittest.TestCase):
    def test_curated_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            j = Journal(Path(tmp), "T1", "C1")
            vault = j.export()
            library = vault / "library"
            library.mkdir(exist_ok=True)
            (library / "분석.md").write_text("기능맵 진단표")
            (vault / "drafts.md").write_text("기능맵 외부초안")
            (library / "외부.md").symlink_to(vault / "drafts.md")
            j.sync(Path(tmp))
            result = j.context(Message("T1", "C1", "1234500000.000001", "", "U1", "기능맵"))
            self.assertIn("library/분석.md", result)
            self.assertIn("진단표", result)
            self.assertNotIn("외부초안", result)
