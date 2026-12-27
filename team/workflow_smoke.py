"""Integration with the installed search stack, public HTTPS and disposable channel."""

import unittest
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory

from .brain import Brain
from .attention import Context
from .journal import Journal
from .ledger import Ledger
from .recovery import audit, backup, restore
from .test_team import M
from .work import command, enqueue, handle


class Live(unittest.TestCase):
    def test_cycle(self):
        """TEAM-FLOW-01 TEAM-FLOW-03 TEAM-FLOW-05 cross-role lookup followed by revocation and recovery."""
        with TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            j = Journal(root, M.team, M.channel)
            b = Brain(j)
            replies = []

            def act(n, text):
                m = replace(M, text=text, ts=f"123456789{n}.000001")
                j.receive(m)
                task = command(m, {})
                self.assertTrue(task)
                self.assertTrue(enqueue(j, m, task))
                handle(b, m, task, lambda role, m, d: replies.append(d), "")

            j.receive(M)
            j.finish(M, "[리서치 · 검토안] QUIZ-7263 문항별 오답 원인")
            act(1, "[공유]")
            key = Ledger(j).list_reviews()[0]["id"]
            act(2, "[검토] " + key)
            act(3, "[승인] " + key)
            q = replace(M, thread="1234567894.000001", ts="1234567894.000001", text="QUIZ-7263")
            self.assertIn("QUIZ-7263", Context(b, q, "product").initial())
            act(4, "[등록] <https://example.org>")
            self.assertIn("자료 등록", replies[-1])
            b.refresh(root)
            self.assertEqual(audit(b)["issues"], [])
            act(5, "[대체] " + key)
            self.assertNotIn("QUIZ-7263", b.lookup("QUIZ-7263"))
            b.refresh(root)
            self.assertIn("QUIZ-7263", b.lookup("QUIZ-7263", as_of="1234567893.000001"))
            path = backup(j, root / "snap")
            dest = root / "recover" / M.team / M.channel
            restore(path, dest)
            r = Journal(root / "recover", M.team, M.channel)
            restored = Brain(r)
            restored.refresh(root)
            self.assertEqual(Ledger(r).list_reviews()[0]["state"], "Superseded")
            self.assertEqual(audit(restored)["issues"], [])
