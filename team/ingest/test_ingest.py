"""TEAM-FLOW-01. No network, model usage or real Slack credentials."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from team.ingest import audit, ingest_file, ingest_slack, ingest_url, sources
from team.ingest.net import fetch


class Intake(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()

    def test_versions(self):
        """TEAM-FLOW-01 retain origins and byte-level history while deduplicating matching text."""
        a = self.root / "a.txt"
        b = self.root / "b.md"
        a.write_text("고객 인터뷰\n")
        b.write_bytes("고객 인터뷰\r\n".encode())
        first = ingest_file(self.root, a)
        self.assertEqual(first, ingest_file(self.root, a))
        self.assertEqual(first.kind, "external")
        self.assertGreater(float(first.ts), 0)
        ingest_file(self.root, b)
        rows = list(sources(self.root))
        self.assertEqual(len(rows), 1)
        self.assertIn("a.txt", rows[0].origin)
        self.assertIn("b.md", rows[0].origin)
        a.write_text("수정된 원문")
        ingest_file(self.root, a)
        self.assertEqual(len(list(sources(self.root))), 2)
        self.assertEqual(audit(self.root), [])
        next((self.root / "intake/objects").glob("*.bin")).write_bytes(b"corrupt")
        self.assertTrue(audit(self.root))

    def test_denied(self):
        """TEAM-FLOW-01 deny link substitution and unsafe destinations."""
        outside = self.root / "notes.md"
        outside.write_text("private")
        link = self.root / "link.md"
        link.symlink_to(outside)
        with self.assertRaises(ValueError):
            ingest_file(self.root, link)
        for url in (
            "file:///tmp/a",
            "https://localhost/",
            "https://127.0.0.1",
            "https://[::1]/",
            "https://user:pw@example.com",
            "https://10.0.0.1",
            "https://example.org:8000/a",
        ):
            with self.assertRaises(ValueError):
                fetch(url)
        with patch(
            "team.ingest.net.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("127.0.0.1", 443))]
        ):
            with self.assertRaises(ValueError):
                fetch("https://public.example/")
        self.assertEqual(list(sources(self.root)), [])

    def test_redirect(self):
        """TEAM-FLOW-01 validate each redirect before retry."""
        with patch("team.ingest.net._request", return_value=(302, "https://127.0.0.1", "", b"")) as req:
            with self.assertRaises(ValueError):
                fetch("https://public.example/")
            self.assertEqual(req.call_count, 1)

    def test_page(self):
        """TEAM-FLOW-01 keep page title and paragraphs, exclude active content."""
        url = "https://example.org/test"
        html = (
            "<title>마켓</title><body><script>secret</script><p>첫 문단</p><p>둘째</p></body>".encode()
        )
        with patch("team.ingest.fetch", return_value=("text/html", html)):
            row = ingest_url(self.root, url)
        self.assertIn("마켓", row.title)
        self.assertIn("첫 문단", row.text)
        self.assertNotIn("secret", row.text)
        self.assertEqual(row.origin, url)

    def test_slack(self):
        """TEAM-FLOW-01 never download Slack attachment outside the given public channel."""
        metadata = dict(
            id="FA1",
            name="memo.txt",
            channels=["COTHER"],
            url_private_download="https://files.slack.com/files-pri/T-FA1/download/memo.txt",
        )

        def info():
            return ("application/json", json.dumps(dict(ok=True, file=metadata)).encode())

        with patch("team.ingest.slack_get", return_value=info()) as get:
            with self.assertRaises(ValueError):
                ingest_slack(self.root, "FA1", "token", "C1")
            self.assertEqual(get.call_count, 1)
        metadata["channels"] = ["C1"]
        with patch("team.ingest.slack_get", side_effect=[info(), ("text/plain", b"memo")]):
            row = ingest_slack(self.root, "FA1", "token", "C1")
            self.assertEqual(row.text, "memo")
            self.assertNotIn("files-pri", row.origin)
        with patch(
            "team.ingest.slack_get",
            return_value=("application/json", b'{"ok":false,"error":"missing_scope"}'),
        ):
            with self.assertRaises(PermissionError):
                ingest_slack(self.root, "FA1", "token", "C1")

    def test_pages(self):
        """TEAM-FLOW-01 retain all PDF page markers and image OCR text."""
        file = self.root / "report.pdf"
        file.write_bytes(b"%PDF-1.4")
        with patch("team.ingest.extract.native", return_value="1쪽\n앞\n2쪽\n뒤") as native:
            self.assertIn("2쪽", ingest_file(self.root, file).text)
            native.assert_called_once()
            image = self.root / "ocr.png"
            image.write_bytes(b"\x89PNG\r\n\x1a\n")
            native.return_value = "인식됨"
            self.assertIn("인식됨", ingest_file(self.root, image).text)

    def test_static_chat_and_missing_body(self):
        """TEAM-FLOW-01 preserve static shared chat roles, reject login-only shells."""
        url = "https://chatgpt.com/share/demo"
        raw = b'<title>study</title><div data-message-author-role="user">who</div><div data-message-author-role="assistant"><p>a team</p></div>'
        with patch("team.ingest.fetch", return_value=("text/html", raw)):
            row = ingest_url(self.root, url)
        self.assertIn("사용자", row.text)
        self.assertIn("도우미", row.text)
        with patch("team.ingest.fetch", return_value=("text/html", b"<title>ChatGPT</title>Login")):
            with self.assertRaises(ValueError):
                ingest_url(self.root, url)

    def test_missing_receipt(self):
        """TEAM-FLOW-01 orphaned objects signal interrupted import."""
        path = self.root / "note.txt"
        path.write_text("Example")
        ingest_file(self.root, path)
        next((self.root / "intake/records").glob("*.json")).unlink()
        self.assertTrue(audit(self.root))

    def test_leak(self):
        """TEAM-FLOW-01 Slack authorization never follows a redirected download."""
        from team.ingest.net import slack_get

        with patch(
            "team.ingest.net._request", return_value=(302, "https://example.org/", "", b"")
        ) as req:
            with self.assertRaises(ValueError):
                slack_get("https://files.slack.com.example.org/files-pri/test", "secret")
            req.assert_not_called()
            with self.assertRaises(PermissionError):
                slack_get("https://files.slack.com/files-pri/test", "secret")
            self.assertEqual(req.call_count, 1)
            with self.assertRaises(ValueError):
                fetch("https://example.org/a?token=private")
            self.assertEqual(req.call_count, 1)
