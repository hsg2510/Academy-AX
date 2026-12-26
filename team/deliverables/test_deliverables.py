"""Offline delivery boundary, no app credentials."""

import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from ..contracts import Message
from ..settings import CHANNEL, TEAM
from . import render, upload

KEY = "0abc12345678"
BODY = "## 기준\n원장과 **고객**\n\n<script>fetch(42)</script> ![](https://example.org)\n\n- 확인\n\n|비교|결과|\n|---|---|\n|첫째|3|"
M = Message(TEAM, CHANNEL, "1765000001.000044", "1765000000.000001", "U123", "보고서")


class Delivery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.folder = self.root / TEAM / CHANNEL
        self.folder.mkdir(parents=True)
        p = patch("team.deliverables.STATE", self.root)
        p.start()
        self.addCleanup(p.stop)
        self.client = Mock()

    def test_render(self):
        """AX-RUN-03 Korean portable formats, inactive markup and idempotence."""
        args = (
            self.folder,
            KEY,
            "<img src=x>",
            "보고서\n" + BODY,
            ["md", "html"],
            "--- a/hello\n+++ b/hello\n",
        )
        paths = render(*args)
        self.assertEqual(paths, render(*args))
        self.assertEqual([p.suffix for p in paths], [".md", ".html", ".patch"])
        self.assertEqual(paths[-1].read_text(), args[-1])
        page = paths[1].read_text()
        for value in (
            "원장과",
            "default-src 'none'",
            "&lt;script&gt;",
            "<table>",
            "<strong>고객</strong>",
        ):
            self.assertIn(value, page)
        for value in ("<img", "<script", "<iframe", "<link"):
            self.assertNotIn(value, page)
        for p in paths:
            self.assertEqual(p.parent, self.folder / "outputs" / KEY)
            self.assertFalse(p.stat().st_mode & 0o077)
        with self.assertRaises(ValueError):
            render(self.folder, KEY, "다른 제목", BODY, ["md"], "")

    def test_paths(self):
        """AX-RUN-03 fail closed on malformed or substituted files."""
        for key, formats in (("../out", ["md"]), (KEY, ["/file"]), (KEY, []), (KEY, ["md", "md"])):
            with self.assertRaises(ValueError):
                render(self.folder, key, "test", BODY, formats, "")
        with patch("team.deliverables.pdf", side_effect=RuntimeError()), self.assertRaises(RuntimeError):
            render(self.folder, KEY, "test", BODY, ["html", "pdf"], "")
        self.assertFalse((self.folder / "outputs" / KEY).exists())
        (self.folder / "outputs" / KEY).symlink_to(self.root)
        with self.assertRaises(ValueError):
            render(self.folder, KEY, "test", BODY, ["md"], "")

    def test_upload(self):
        """AX-RUN-03 private uploads go to the original public workspace thread only."""
        paths = render(self.folder, KEY, "title", BODY, ["md", "html"], "")
        self.client.files_upload_v2.return_value = {"ok": True, "files": [{"id": "F1"}, {"id": "F2"}]}
        for m in (replace(M, team="evil"), replace(M, channel="other"), replace(M, thread="oops")):
            with self.assertRaises(ValueError):
                upload(self.client, m, paths)
        with self.assertRaises(ValueError):
            upload(self.client, M, [Path(__file__)])
        self.client.files_upload_v2.assert_not_called()
        upload(self.client, M, paths)
        call = self.client.files_upload_v2.call_args.kwargs
        self.assertEqual(call["channel"], CHANNEL)
        self.assertEqual(call["thread_ts"], M.thread)
        self.assertEqual(call["file_uploads"][0]["file"], paths[0].read_bytes())
        self.client.files_upload_v2.side_effect = TimeoutError("secret")
        with self.assertRaises(RuntimeError) as err:
            upload(self.client, M, paths)
        self.assertNotIn("secret", str(err.exception))
        self.assertEqual(self.client.files_upload_v2.call_count, 2)
        paths[0].write_text("tamper")
        with self.assertRaises(ValueError):
            upload(self.client, M, paths)
        paths[0].unlink()
        paths[0].symlink_to(paths[1])
        with self.assertRaises(ValueError):
            upload(self.client, M, paths)
        self.assertEqual(self.client.files_upload_v2.call_count, 2)

    def test_confirm(self):
        """AX-RUN-03 unconfirmed uploads are failures, including incomplete acknowledgements."""
        paths = render(self.folder, KEY, "title", BODY, ["md"], "")
        for result in ({"ok": False}, {"ok": True, "files": []}, {"ok": True, "files": [{}]}):
            self.client.files_upload_v2.return_value = result
            with self.assertRaises(RuntimeError):
                upload(self.client, M, paths)
        self.assertEqual(self.client.files_upload_v2.call_count, 3)
