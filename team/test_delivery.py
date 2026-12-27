"""Exercise the listener's actual entry points with disposable journals and no tokens."""

import hashlib
import json
from dataclasses import replace
from types import SimpleNamespace
from unittest.mock import patch

from .brain import Brain
from .commands import operate
from .deliverables import design_preview
from .dispatch import dispatch
from .journal import Journal
from .ledger import Ledger
from .recovery import backup, restore
from .test_team import Listener, M
from .work import enqueue, handle, submit


class Case(Listener):
    def setUp(self):
        super().setUp()
        self.next = replace(M, ts="1234567891.000001", text="[공유]")


class Quick(Case):
    def test_success_survives_sibling_failure(self):
        """AX-HERMES-03 the failure receipt is sent but never shared as an answer."""
        m = replace(M, text="<@U1> <@U2> 의견 부탁해요")
        self.j.receive(m)
        self.b.model.side_effect = [ValueError("classifier"), RuntimeError("secret"), "성공"]
        dispatch(self.b, m, {"U1": "product", "U2": "ux"}, self.post)
        first, second = [call.args for call in self.post.call_args_list]
        self.assertEqual([first[0], second[0]], ["product", "ux"])
        self.assertIn("보류", first[2])
        self.assertNotIn("secret", first[2])
        self.assertIn("성공", second[2])
        ledger = Ledger(self.j)
        submit(self.j, self.next, ledger)
        product = ledger.get(m.ts)
        self.assertEqual(product["role"], "ux")
        self.assertEqual(product["body"], second[2])
        self.assertNotIn("보류", self.j.context(self.next))

    def test_legacy_failure_not_shared(self):
        """AX-HERMES-03 Old receipts are filtered without changing the historical row."""
        from .worker import section

        failed = section("research", "답변 보류 · 담당 모델 응답을 확인할 수 없습니다.", M.source)
        success = section("product", "정상 답변", M.source)
        original = failed + "\n\n" + success
        self.j.receive(M)
        self.j.finish(M, original)
        self.assertNotIn("답변 보류", self.j.context(self.next))
        self.assertEqual(self.j.materials()[0][0][-1], success)
        with self.j.transaction() as db:
            self.assertEqual(db.execute("SELECT draft FROM messages").fetchone()[0], original)

    def test_no_failure_draft(self):
        m = replace(M, text="<@U1> 의견 부탁해요")
        self.j.receive(m)
        self.b.model.side_effect = RuntimeError()
        dispatch(self.b, m, {"U1": "product"}, self.post)
        self.post.assert_called_once()
        self.assertFalse(self.j.materials()[0][0][-1])
        with self.assertRaises(ValueError):
            submit(self.j, self.next, Ledger(self.j))


class Queue(Case):
    def status(self, journal):
        return operate(journal, SimpleNamespace(action="status"))

    def test_failure_does_not_block_next_job(self):
        """AX-HERMES-04 never replay an uncertain write after an unexpected exception."""
        task = ("design", "create")
        for message in (M, self.next):
            self.j.receive(message)
            self.assertTrue(enqueue(self.j, message, task))
        with patch("team.design.design.deliver", side_effect=RuntimeError("privateURL")) as deliver:
            with self.assertRaises(RuntimeError):
                handle(self.b, M, task, self.post, "")
            reopened = Journal(self.root, M.team, M.channel)
            reopened.retry()
            self.assertEqual(Ledger(reopened).pending(), (self.next, task))
            handle(Brain(reopened), M, task, self.post, "")
            deliver.assert_called_once()
        status = self.status(reopened)
        self.assertEqual(status["jobs"], {"held": 1, "queued": 1})
        self.assertEqual(
            status["held_jobs"], [{"ts": M.ts, "kind": "design", "error": "RuntimeError"}]
        )
        self.assertNotIn("privateURL", json.dumps(status))
        self.post.assert_not_called()

    def test_failed_digest_does_not_become_draft(self):
        task = ("digest", "")
        self.j.receive(M)
        enqueue(self.j, M, task)
        handle(self.b, M, task, self.post, "")
        self.assertIn("보류", self.post.call_args.args[2])
        self.assertFalse(self.j.materials()[0][0][-1])

    def test_post_error_does_not_reopen_a_completed_job(self):
        self.j.receive(M)
        task = ("submit", "")
        enqueue(self.j, M, task)
        self.post.side_effect = TimeoutError()
        with self.assertRaises(TimeoutError):
            handle(self.b, M, task, self.post, "")
        self.j.retry()
        handle(self.b, M, task, self.post, "")
        self.post.assert_called_once()
        self.assertEqual(self.status(self.j)["jobs"], {"done": 1})
        self.assertFalse(self.status(self.j)["held_jobs"])


class Preview(Case):
    def setUp(self):
        super().setUp()
        self.data = b"\x89PNG\r\n\x1a\npreview"
        (self.path,) = design_preview(self.j.folder, "0123456789ab", self.data)
        self.rel = self.path.relative_to(self.j.folder)

    def test_preview_survives_backup(self):
        """AX-HERMES-05 only a scoped preview is included and checked during restore."""
        self.path.with_name("private.png").write_bytes(self.data)
        self.path.with_name("AX-deadbeef1234.png").write_bytes(self.data)
        snap = backup(self.j, self.root / "snap")
        dest = self.root / "restored"
        restore(snap, dest)
        saved = dest / self.rel
        self.assertEqual(saved.read_bytes(), self.data)
        self.assertEqual(set(saved.parent.iterdir()), {saved, saved.parent / "manifest.json"})
        receipt = json.loads((saved.parent / "manifest.json").read_text())
        self.assertEqual(receipt["hashes"], {saved.name: hashlib.sha256(self.data).hexdigest()})
        (snap / self.rel).write_bytes(b"changed")
        with self.assertRaises(ValueError):
            restore(snap, self.root / "again")

    def test_tampered_original_is_not_rehashed_as_valid(self):
        self.path.write_bytes(self.data + b"changed")
        with self.assertRaises(ValueError):
            backup(self.j, self.root / "snap")

    def test_restore_legacy_snapshot_without_png(self):
        snap = backup(self.j, self.root / "snap")
        (snap / self.rel).unlink(missing_ok=True)
        manifest = snap / "manifest.json"
        entries = json.loads(manifest.read_text())
        entries.pop(str(self.rel), None)
        manifest.write_text(json.dumps(entries))
        dest = self.root / "legacy"
        restore(snap, dest)
        self.assertTrue((dest / "journal.sqlite3").exists())
        self.assertFalse((dest / self.rel).exists())
