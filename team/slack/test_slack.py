"""Offline Slack boundary tests. No credentials or SDK required."""

import json
import unittest
from contextlib import redirect_stderr
from dataclasses import replace
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

from team.contracts import Message
from team.slack import _identity, _listener, _message, _Session

TEAM, CHANNEL, BOT = "T123", "C123", "U123"
TS, ROOT = "1765000001.000044", "1765000000.000001"
SOURCE = Message(TEAM, CHANNEL, TS, ROOT, "U222", "논의")
EVENT = dict(
    type="message",
    channel_type="channel",
    channel=CHANNEL,
    user="U222",
    ts=TS,
    text="논의",
    thread_ts=ROOT,
)
PAYLOAD = dict(type="event_callback", team_id=TEAM, event=EVENT)


class SlackTest(unittest.TestCase):
    def test_scope(self):
        """TEAM-BRAIN-01 Only human plain messages from one channel."""
        parse = lambda payload: _message(payload, TEAM, CHANNEL, BOT)
        self.assertEqual(parse(PAYLOAD), SOURCE)
        parent = EVENT.copy()
        del parent["thread_ts"]
        self.assertEqual(parse(dict(PAYLOAD, event=parent)).thread, TS)
        for payload in (
            None,
            [],
            {},
            dict(PAYLOAD, event=[]),
            dict(PAYLOAD, team_id="T2"),
            dict(PAYLOAD, is_ext_shared_channel=True),
        ):
            self.assertIsNone(parse(payload))
        for change in (
            dict(type="reaction_added"),
            dict(channel_type="im"),
            dict(channel="C2"),
            dict(user=BOT),
            dict(bot_id="B2"),
            dict(subtype="message_changed"),
            dict(subtype="message_deleted"),
            dict(team="T2"),
            dict(user=None),
            dict(user="..."),
            dict(ts="later"),
            dict(text="   "),
            dict(text=True),
            dict(thread_ts=None),
        ):
            with self.subTest(change=change):
                self.assertIsNone(parse(dict(PAYLOAD, event=dict(EVENT, **change))))

    def test_ack_after_storage(self):
        calls = []
        socket = Mock()
        socket.send_socket_mode_response.side_effect = calls.append
        event = SimpleNamespace(type="events_api", envelope_id="E", payload=PAYLOAD)
        listener = _listener(TEAM, CHANNEL, BOT, lambda m: calls.append(m) or False, dict)
        listener(socket, event)
        self.assertEqual(calls, [SOURCE, {"envelope_id": "E"}])
        listener = _listener(TEAM, CHANNEL, BOT, Mock(side_effect=OSError("secret")), dict)
        with redirect_stderr(StringIO()) as out:
            listener(socket, event)
        self.assertNotIn("secret", out.getvalue())
        self.assertEqual(socket.send_socket_mode_response.call_count, 1)
        event.payload = dict(PAYLOAD, team_id="T2")
        listener(socket, event)
        self.assertEqual(socket.send_socket_mode_response.call_count, 2)

    def test_identity(self):
        web = Mock()
        web.auth_test.return_value = dict(team_id=TEAM, user_id=BOT, bot_id="B1")
        info = dict(id=CHANNEL, is_member=True, is_channel=True, is_private=False)
        web.conversations_info.return_value = dict(channel=info)
        self.assertEqual(_identity(web, TEAM, CHANNEL), BOT)
        with self.assertRaises(ValueError):
            _identity(web, "T2", CHANNEL)
        for change in (
            dict(is_member=False),
            dict(is_private=True),
            dict(is_ext_shared=True),
            dict(is_archived=True),
        ):
            web.conversations_info.return_value = dict(channel=dict(info, **change))
            with self.assertRaises(ValueError):
                _identity(web, TEAM, CHANNEL)

    def test_only_safe_thread_reply(self):
        socket = Mock()
        session = _Session(TEAM, CHANNEL, BOT, socket)
        for invalid in (
            replace(SOURCE, team="T2"),
            replace(SOURCE, channel="C2"),
            replace(SOURCE, thread=""),
        ):
            with self.assertRaises(ValueError):
                session.post(invalid, "초안")
        socket.web_client.chat_postMessage.assert_not_called()
        session.post(SOURCE, "<!channel> <@U1> @here")
        args = socket.web_client.chat_postMessage.call_args.kwargs
        self.assertEqual(args["thread_ts"], ROOT)
        self.assertEqual(args["channel"], CHANNEL)
        self.assertFalse(args["mrkdwn"] or args["unfurl_links"] or args["unfurl_media"])
        self.assertNotIn("<", args["text"])
        self.assertNotIn("@", args["text"])
        socket.web_client.chat_postMessage.side_effect = OSError("secret")
        with self.assertRaises(RuntimeError) as raised:
            session.post(SOURCE, "초안")
        self.assertNotIn("secret", str(raised.exception))
        session.close()
        socket.close.assert_called_once_with()

    def test_manifest(self):
        data = json.loads(Path(__file__).with_name("apps").joinpath("secretary.json").read_text())
        self.assertTrue(data["settings"]["socket_mode_enabled"])
        self.assertEqual(data["settings"]["event_subscriptions"]["bot_events"], ["message.channels"])
        self.assertEqual(
            set(data["oauth_config"]["scopes"]["bot"]),
            {"channels:history", "channels:read", "chat:write", "files:read", "files:write"},
        )
