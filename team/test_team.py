import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock

from .contracts import Message
from .model import Hermes, initialize
from .worker import process, reply

M = Message("T123", "C123", "1234567890.000001", "1234567890.000001", "U123", "출결 화면 검토")


class Routing(unittest.TestCase):
    def test_roles(self):
        for role in ["product", "ux", "engineering", "research", "secretary"]:
            model = Mock(side_effect=[json.dumps([role]), "검토 결과"])
            result = reply(M, "근거 #1", model)
            self.assertIn(M.source, result)
            self.assertIn("검토 결과", result)
            self.assertEqual(model.call_args.args[0], role)
            self.assertIn("근거 #1", model.call_args.args[1])

    def test_silence(self):
        self.assertEqual(reply(M, "", Mock(return_value="[]")), "")
        for data in ['["shell"]', '"ux"', "bad"]:
            with self.assertRaises(ValueError):
                reply(M, "", Mock(return_value=data))


class Delivery(unittest.TestCase):
    def test_draft(self):
        journal = Mock()
        journal.context.return_value = ""
        model = Mock(side_effect=['["ux"]', "화면"])
        process(journal, M, model, None)
        journal.finish.assert_called_once()
        post = Mock(side_effect=RuntimeError)
        with self.assertRaises(RuntimeError):
            process(journal, M, Mock(side_effect=['["ux"]', "draft"]), post)
        journal.failed.assert_not_called()
        journal.finish.return_value = False
        process(journal, M, Mock(side_effect=['["ux"]', "draft"]), post)
        post.assert_called_once()

    def test_failure(self):
        journal, post = Mock(), Mock()
        journal.context.return_value = ""
        with self.assertRaises(ValueError):
            process(journal, M, Mock(return_value="bad"), post)
        journal.failed.assert_called_once_with(M)
        post.assert_not_called()


class Isolation(unittest.TestCase):
    def test_clean(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            initialize(root)
            with self.assertRaises(ValueError):
                Hermes(root, {})
            model = Hermes(
                root, dict(AX_MODEL="sample", AX_KEY="test", SLACK_TOKEN="private", CODEX_HOME="/tmp")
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
        from .journal import Journal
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


class Bots(unittest.TestCase):
    def test_dispatch(self):
        from dataclasses import replace

        from .slack.fleet import Fleet
        from .worker import ROLES

        bots = {name: Mock(user_id=f"U{i}") for i, name in enumerate(ROLES)}
        fleet = Fleet(bots)
        journal = Mock()
        journal.context.return_value = ""
        m = replace(M, text="<@U2> 의견 부탁해요")
        process(journal, m, Mock(return_value="초안"), fleet.post, fleet.identities)
        bots["ux"].post.assert_called_once()
        bots["secretary"].post.assert_not_called()
        bots["ux"] = bots["secretary"]
        with self.assertRaises(ValueError):
            Fleet(bots)


class Regression(unittest.TestCase):
    def test_late(self):
        from dataclasses import replace

        from .journal import Journal

        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            j = Journal(root, M.team, M.channel)
            j.archive(replace(M, text="긴 메시지 " * 2000 + "말미의 핵심단어"))
            (j.export() / "project.md").write_text("팀 현황 참조")
            evidence = j.context(replace(M, ts="1999999999.000001", text="핵심단어"))
            self.assertIn("말미의 핵심단어", evidence)
            self.assertIn("팀 현황 참조", evidence)

    def test_independent(self):
        from dataclasses import replace

        m = replace(M, text="<@U1> <@U2> <@U3>")
        ids = dict(U1="product", U2="ux", U3="engineering")
        journal = Mock()
        journal.context.return_value = ""
        post = Mock(side_effect=[RuntimeError, None, None])
        with self.assertRaises(RuntimeError):
            process(journal, m, Mock(return_value="검토"), post, ids)
        self.assertEqual(post.call_count, 3)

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
