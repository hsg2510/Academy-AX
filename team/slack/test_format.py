"""AX-COLLAB-09. Exercise the outgoing SDK arguments without contacting Slack."""

import unittest
from unittest.mock import Mock

from . import _Session
from .test_slack import BOT, CHANNEL, ROOT, SOURCE, TEAM


class Formatting(unittest.TestCase):
    def send(self, draft):
        socket = Mock()
        _Session(TEAM, CHANNEL, BOT, socket).post(SOURCE, draft)
        socket.web_client.chat_postMessage.assert_called_once()
        args = socket.web_client.chat_postMessage.call_args.kwargs
        self.assertEqual((args["channel"], args["thread_ts"]), (CHANNEL, ROOT))
        self.assertEqual(args["parse"], "none")
        self.assertFalse(args["link_names"] or args["unfurl_media"] or args["unfurl_links"])
        return args

    def test_review(self):
        draft = f"## 검토\n**질문 → UX** · [원 요청]({SOURCE.source})\nhttps://example.org/guide."
        args = self.send(draft)
        self.assertTrue(args["mrkdwn"])
        self.assertEqual(
            args["text"],
            "*검토*\n*질문 → UX* · <"
            + SOURCE.source.replace("&", "&amp;")
            + "|원 요청>\n<https://example.org/guide>.",
        )

    def test_code_and_mentions(self):
        code = "`**예시**`\n```\n# 예시\n[이름](https://example.org)\n```"
        draft = f"**결과**\n{code}\n<!channel> <@U1> <#C1> @here &lt;!everyone&gt;"
        args = self.send(draft)
        self.assertTrue(args["mrkdwn"])
        self.assertIn(code, args["text"])
        self.assertIn("&amp;lt;!everyone&amp;gt;", args["text"])
        self.assertNotIn("<", args["text"])
        self.assertNotIn("@", args["text"])

    def test_unsafe_link_cannot_generate_slack_controls(self):
        for url in (
            "javascript:alert(1)",
            "data:text/plain,hello",
            "https://user@example.org",
            "https://example.org|bad",
            "https://example.org/\\route",
            "https://[invalid",
            "https://example.org:90000",
            "https://example.org/><!channel>",
        ):
            with self.subTest(url=url):
                args = self.send(f"**검토** [참고]({url})")
                self.assertNotIn("<", args["text"])
                self.assertNotIn("@", args["text"])

    def test_untrusted_link_label(self):
        args = self.send("[참고|<!channel> @here](https://example.org/?a=1&b=2)")
        self.assertNotIn("<!", args["text"])
        self.assertNotIn("@", args["text"])
        self.assertLessEqual(args["text"].count("|"), 1)

    def test_code_preserves_decorators(self):
        text = self.send("`@dataclass`\n```\n@staticmethod\n```\n@here")["text"]
        self.assertIn("@dataclass", text)
        self.assertIn("@staticmethod", text)
        self.assertNotIn("@here", text)
