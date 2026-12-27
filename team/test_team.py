import json
import unittest
from dataclasses import replace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

from .brain import Brain
from .contracts import Message
from .dispatch import dispatch
from .journal import Journal
from .model import Hermes
from .profiles import initialize
from .worker import ROLES

M = Message("T123", "C123", "1234567890.000001", "1234567890.000001", "U123", "출결 화면 검토")


def quick(*roles):
    return json.dumps({"roles": roles, "job": False, "web": False})


class Listener(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.j = Journal(self.root, M.team, M.channel)
        self.b = Brain(self.j, Mock())
        self.post = Mock()


class Routing(Listener):
    def test_roles(self):
        (self.j.export() / "project.md").write_text("근거 #1")
        for index, role in enumerate(ROLES):
            m = replace(M, ts=f"123456789{index}.000001")
            self.j.receive(m)
            self.b.model.side_effect = [quick(role), "검토 결과"]
            dispatch(self.b, m, {}, self.post)
            sent_role, message, body = self.post.call_args.args
            self.assertEqual((sent_role, message), (role, m))
            self.assertIn(m.source, body)
            self.assertIn("검토 결과", body)
            self.assertEqual(self.b.model.call_args.args[0], role)
            self.assertIn("근거 #1", self.b.model.call_args.args[1])
        self.assertEqual(self.post.call_count, len(ROLES))

    def test_silence(self):
        self.j.receive(M)
        self.b.model.return_value = quick()
        dispatch(self.b, M, {}, self.post)
        invalid = [
            quick("shell"),
            quick("ux", "product", "research"),
            quick(["ux"]),
            '{"job":false,"web":false}',
            '"ux"',
            "bad",
        ]
        for index, data in enumerate(invalid, 1):
            m = replace(M, ts=f"123456789{index}.000001")
            self.j.receive(m)
            self.b.model.return_value = data
            with self.assertRaises(ValueError):
                dispatch(self.b, m, {}, self.post)
        self.post.assert_not_called()


class Delivery(Listener):
    def test_draft(self):
        self.j.receive(M)
        self.b.model.side_effect = [quick("ux"), "화면"] * 3
        dispatch(self.b, M, {}, None)
        self.assertIn("화면", self.j.materials()[0][0][-1])
        m = replace(M, ts="1234567891.000001")
        self.j.receive(m)
        self.post.side_effect = RuntimeError
        dispatch(self.b, m, {}, self.post)
        self.j.retry()
        self.assertIsNone(self.j.pending())
        dispatch(self.b, m, {}, self.post)
        self.post.assert_called_once()

    def test_failure(self):
        self.j.receive(M)
        self.b.model.return_value = "bad"
        with self.assertRaises(ValueError):
            dispatch(self.b, M, {}, self.post)
        self.assertIsNone(self.j.pending())
        self.j.retry()
        self.assertEqual(self.j.pending(), M)
        self.post.assert_not_called()


class Isolation(unittest.TestCase):
    def test_clean(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            initialize(root)
            with self.assertRaises(ValueError):
                Hermes(root, {})
            model = Hermes(
                root,
                dict(AX_MODEL="sample", AX_KEY="test", SLACK_TOKEN="private", CODEX_HOME="/tmp"),
            )
            env = model.environment("product")
            self.assertNotIn("SLACK_TOKEN", env)
            self.assertNotIn("CODEX_HOME", env)
            self.assertNotEqual(env["HOME"], model.environment("ux")["HOME"])
            self.assertTrue(Path(env["HERMES_HOME"], "SOUL.md").exists())
            with self.assertRaises(ValueError):
                model.environment("../")


class History(unittest.TestCase):
    def test_import(self):
        from .slack import backfill

        with TemporaryDirectory() as tmp:
            j = Journal(Path(tmp), M.team, M.channel)
            event = dict(
                type="message",
                channel_type="channel",
                ts=M.ts,
                user=M.user,
                channel=M.channel,
                text=M.text,
            )
            record = dict(type="event_callback", team_id=M.team, event=event)
            data = [
                record,
                record,
                dict(record, team_id="T555", event=dict(event, ts="1234567891.000002")),
            ]
            self.assertEqual(backfill(data, M.team, M.channel, j.archive), 1)
            self.assertIsNone(j.pending())
            self.assertFalse(j.receive(M))


class Bots(Listener):
    def test_dispatch(self):
        from .slack.fleet import Fleet

        bots = {name: Mock(user_id=f"U{i}") for i, name in enumerate(ROLES)}
        fleet = Fleet(bots)
        ux_id = bots["ux"].user_id
        m = replace(M, text=f"<@{ux_id}> 의견 부탁해요")
        self.j.receive(m)
        self.b.model.side_effect = [quick("product"), "초안"]
        dispatch(self.b, m, fleet.identities, fleet.post)
        bots["ux"].post.assert_called_once()
        bots["secretary"].post.assert_not_called()
        bots["ux"] = bots["secretary"]
        with self.assertRaises(ValueError):
            Fleet(bots)


class Regression(Listener):
    def test_late(self):
        self.j.archive(replace(M, text="긴 메시지 " * 2000 + "말미의 핵심단어"))
        (self.j.export() / "project.md").write_text("팀 현황 참조")
        evidence = self.j.context(replace(M, ts="1999999999.000001", text="핵심단어"))
        self.assertIn("말미의 핵심단어", evidence)
        self.assertIn("팀 현황 참조", evidence)

    def test_independent(self):
        m = replace(M, text="<@U1> <@U2> <@U3>")
        ids = {"U1": "product", "U2": "ux", "U3": "engineering"}
        self.j.receive(m)
        self.b.model.side_effect = [quick("secretary"), "기획", "디자인", "개발"]
        self.post.side_effect = [RuntimeError, None, None]
        dispatch(self.b, m, ids, self.post)
        self.assertEqual([call.args[0] for call in self.post.call_args_list], list(ids.values()))

    def test_backlog(self):
        from .worker import eligible

        self.assertFalse(eligible(M, 1234567891))
        self.assertTrue(eligible(M, 1234567889))
        self.assertFalse(eligible(M, None))

    def test_credential_boundary(self):
        from unittest.mock import patch

        from .model import Subscription

        with patch("team.model.subprocess.run") as login:
            login.return_value = Mock(returncode=1)
            with self.assertRaises(ValueError):
                Subscription(Path("/team"), Path("/user"))
            login.return_value = Mock(returncode=0, stderr="Logged in using ChatGPT", stdout="")
            env = Subscription(Path("/team"), Path("/user")).environment("ux")
            self.assertEqual(env["CODEX_HOME"], "/user/.codex")
            self.assertNotIn("AX_SECRETARY_BOT", env)
