"""Exercise Hermes Kanban, including claims and its real dependency graph."""

import os
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from . import Board, _launch


class HermesBoard(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.db = self.root / "collab.sqlite3"
        context = patch.dict(os.environ, HERMES_HOME=str(self.root / "personal"))
        context.start()
        self.addCleanup(context.stop)

    def open(self):
        board = Board(self.root)
        self.addCleanup(board.close)
        return board

    def test_handoff(self):
        """AX-COLLAB-02 AX-COLLAB-03 wait for replies, resume after restart, reject stale claims."""
        board = self.open()
        request = {"query": "구현 가능한가요?"}
        board.add("A", "ask", "engineering", request)
        board.add("A", "ask", "engineering", request)
        board.add("A", "resume", "ux", {}, parents=("ask",))
        board.add("B", "ask", "product", {})
        for _ in range(2):
            board.comment("A", "ask", "ux", request["query"])
        self.assertEqual(board.comments("A", "ask"), [("ux", request["query"])])
        self.assertEqual(board.comments("B", "ask"), [])
        self.assertEqual(board.cards("A")["resume"].status, "todo")
        self.assertIsNone(board.claim("A", "resume"))
        stale = board.claim("A", "ask")
        self.assertIsInstance(stale, int)
        self.assertIsNone(board.claim("A", "ask"))
        board.close()

        board = self.open()
        board.recover("A")
        current = board.claim("A", "ask")
        self.assertNotEqual(stale, current)
        self.assertFalse(board.finish("A", "ask", stale, {}))
        self.assertFalse(board.finish("A", "ask", None, {}))
        answer = {"body": "구현 가능", "patch": "내용" * 100000}
        self.assertTrue(board.finish("A", "ask", current, answer))
        self.assertFalse(board.finish("A", "ask", current, answer))
        board.comment("A", "ask", "engineering", answer["body"])
        board.recover("A")
        done = board.cards("A")["ask"]
        self.assertEqual((done.role, done.data, done.result), ("engineering", request, answer))
        self.assertEqual(board.comments("A", "ask")[-1], ("engineering", answer["body"]))
        self.assertIsNone(board.claim("A", "ask"))
        self.assertIsInstance(board.claim("A", "resume"), int)
        self.assertEqual(board.cards("B")["ask"].status, "ready")
        self.assertFalse((self.root / "personal").exists())
        self.assertEqual(self.db.stat().st_mode & 0o777, 0o600)
        with closing(sqlite3.connect(self.db.as_uri() + "?mode=ro", uri=True)) as db:
            for table, count in [("tasks", 3), ("task_links", 1), ("task_comments", 2)]:
                self.assertEqual(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0], count)

    def test_cancel(self):
        """AX-COLLAB-03 queued and executing children stay cancelled after restart."""
        board = self.open()
        board.add("A", "ask", "ux", {})
        board.add("A", "resume", "product", {}, ("ask",))
        board.add("A", "ready", "research", {})
        board.add("B", "ask", "ux", {})
        run = board.claim("A", "ask")
        with self.assertRaises(ValueError):
            board.cancel(None)
        board.cancel("A")
        self.assertFalse(board.finish("A", "ask", run, {"body": "late"}))
        board.recover("A")
        board.add("A", "ask", "ux", {})
        for key in ("ask", "resume", "ready"):
            self.assertIsNone(board.claim("A", key))
        self.assertIsInstance(board.claim("B", "ask"), int)

    def test_worker_lost(self):
        """AX-COLLAB-03 a broken Kanban connection must not mask the failed call on shutdown."""
        workers = []

        def start(*args):
            worker = _launch(*args)
            workers.append(worker)
            return worker

        with patch("team.kanban._launch", start):
            board = self.open()
        workers[0].kill()
        workers[0].wait(timeout=3)
        with self.assertRaises(ConnectionError):
            board.cards("A")
        board.close()

    def test_links(self):
        """AX-COLLAB-03 a board or SQLite sidecar must not point outside the channel."""
        other = self.root / "outside"
        other.write_text("untouched")
        for path in (
            self.db,
            self.root / "collab.sqlite3-wal",
            self.root / "collab.sqlite3.init.lock",
        ):
            path.symlink_to(other)
            with self.assertRaises(ValueError):
                self.open()
            path.unlink()
        os.link(other, self.db)
        with self.assertRaises(ValueError):
            self.open()
        self.assertEqual(other.read_text(), "untouched")
