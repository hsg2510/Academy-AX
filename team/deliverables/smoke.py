"""Explicit macOS smoke test, without Slack credentials."""

import tempfile
import unittest
from pathlib import Path

from ..ingest.extract import native
from . import render
from .test_deliverables import BODY, KEY


class PDF(unittest.TestCase):
    def test_korean(self):
        """AX-RUN-03 multipage Korean text survives PDFKit extraction."""
        body = (
            BODY
            + "\n"
            + "".join(f"{idx}. 이번 주 검토 항목입니다.\n" for idx in range(1, 89))
            + "마지막 검토 의견"
        )
        with tempfile.TemporaryDirectory() as tmp:
            (path,) = render(Path(tmp).resolve(), KEY, "팀 의사결정 보고서", body, ["pdf"])
            data = path.read_bytes()
            self.assertTrue(data.startswith(b"%PDF-"))
            text = native(data)
            self.assertGreaterEqual(text.count("ACADEMY"), 2)
            self.assertNotIn("**고객**", text)
            self.assertNotIn("---|---", text)
            self.assertIn("비교", text)
            for s in ("팀 의사결정 보고서", "44. 이번 주 검토", "마지막 검토 의견"):
                self.assertIn(s, text)


class SDK(unittest.TestCase):
    def test_v2(self):
        """AX-RUN-03 use real SDK serialization with network operations intercepted."""
        from types import SimpleNamespace
        from unittest.mock import patch

        from ..settings import CHANNEL, TEAM
        from . import upload
        from .test_deliverables import M

        try:
            from slack_sdk.web import WebClient
        except ImportError:
            self.skipTest("Run with Hermes venv to cover the installed Slack SDK")

        client = WebClient(token="fixture", retry_handlers=[])
        tickets = [
            {"file_id": "F1", "upload_url": "https://example.invalid/1"},
            {"file_id": "F2", "upload_url": "https://example.invalid/2"},
        ]
        ack = {"ok": True, "files": [{"id": "F1"}, {"id": "F2"}]}
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            folder = root / TEAM / CHANNEL
            folder.mkdir(parents=True)
            paths = render(folder, KEY, "공유 검토용", BODY, ["md", "html"])
            with (
                patch("team.deliverables.STATE", root),
                patch.object(client, "files_getUploadURLExternal", side_effect=tickets),
                patch.object(client, "_upload_file", return_value=SimpleNamespace(status=200)) as post,
                patch.object(client, "files_completeUploadExternal", return_value=ack) as complete,
                patch("socket.socket.connect", side_effect=AssertionError("offline only")),
            ):
                upload(client, M, paths)
            self.assertEqual(
                [c.kwargs["data"] for c in post.call_args_list], [p.read_bytes() for p in paths]
            )
            self.assertEqual(complete.call_args.kwargs["channel_id"], CHANNEL)
            self.assertEqual(complete.call_args.kwargs["thread_ts"], M.thread)
