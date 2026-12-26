"""Use the real queue with a detached Figma transport and Slack outbox."""

import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from team.brain import Brain
from team.contracts import Message
from team.journal import Journal
from team.settings import CHANNEL, TEAM
from team.work import command, enqueue, handle

from .client import bound_file, obj

FIRST = Message(
    TEAM, CHANNEL, "1234567890.000001", "1234567890.000001", "U121", "<@U89> [피그마 생성] 로그인"
)
IDS = {"U89": "ux", "U90": "research"}


class Flow(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.j = Journal(self.root, TEAM, CHANNEL)
        self.b = Brain(self.j, Mock(return_value="안별 흐름을 비교하세요."))
        self.post = Mock()
        self.upload = Mock()
        self.client = Mock()
        self.client.key = "Ax001"
        self.client.write.return_value = "12:13"
        self.client.read.return_value = {"node": "12:13", "width": 390, "height": 680}
        self.client.capture.return_value = b"\x89PNG\r\n\x1a\ntest"
        for key in ("connect", "plan", "verify"):
            target = patch("team.design.design." + key)
            setattr(self, key, target.start())
            self.addCleanup(target.stop)
        self.connect.return_value.__enter__.return_value = self.client
        self.plan.return_value = {"name": "로그인", "width": 390, "children": [{"text": "시작하기"}]}

    def fire(self, m, live=True):
        task = command(m, IDS)
        self.assertEqual(task[0], "design")
        self.j.receive(m)
        enqueue(self.j, m, task)
        handle(self.b, m, task, self.post if live else None, "", self.upload)
        handle(self.b, m, task, self.post, "", self.upload)

    def test_AX_FIG_01_explicit(self):
        for msg in (
            replace(FIRST, channel="C100"),
            replace(FIRST, team="T1"),
            replace(FIRST, user="local"),
            replace(FIRST, text="[피그마 생성] 새 화면"),
            replace(FIRST, text="<@U90> [피그마 생성] 새 화면"),
            replace(FIRST, text="<@U89> 피그마 쓰기 방법은?"),
        ):
            self.assertIsNone(command(msg, IDS))
        direct = replace(
            FIRST,
            text="<@U89> <https://example.com|글> 이 기능을 figma를 사용해서 여러가지 안을 제시해줘.",
        )
        self.assertEqual(command(direct, IDS)[0], "design")
        for body in (
            "Figma를 사용하지 말고 화면을 만들어줘",
            "<https://example.com|Figma로 화면 만들어줘> 분석해줘",
            "Figma에서 수정해도 될까?",
        ):
            self.assertIsNone(command(replace(FIRST, text="<@U89> " + body), IDS))
        self.fire(FIRST, False)
        self.connect.assert_not_called()
        self.post.assert_not_called()

    def test_AX_FIG_01_scope(self):
        self.fire(replace(FIRST, text="<@U89> [피그마 수정] 제목 변경"))
        self.client.write.assert_not_called()
        self.assertNotIn("https://www.figma.com", self.post.call_args.args[-1])

    def test_AX_FIG_03_share(self):
        self.fire(FIRST)
        self.post.assert_called_once()
        self.upload.assert_called_once()
        self.assertEqual(self.post.call_args.args[:2], ("ux", FIRST))
        self.assertIn("https://www.figma.com/design/Ax001?node-id=12-13", self.post.call_args.args[-1])
        self.assertEqual(self.upload.call_args.args[1][0].read_bytes(), self.client.capture.return_value)
        self.client.write.assert_called_once()
        self.assertEqual([c.args for c in self.client.read.call_args_list], [("12:13",)] * 2)
        self.verify.assert_called_once()
        self.client.capture.assert_called_once()
        edit = replace(FIRST, ts="1234567891.000002", text="<@U89> [피그마 수정] 문구 변경 첨부 없이")
        self.client.write.return_value = "12:14"
        self.plan.return_value = {"name": "로그인", "width": 390, "children": [{"text": "계속하기"}]}
        self.fire(edit)
        self.assertIn("v2", self.post.call_args.args[-1])
        self.upload.assert_called_once()
        self.assertEqual(self.client.write.call_args.args[1]["node"], "12:13")

    def test_AX_FIG_03_verify_failure(self):
        self.verify.side_effect = ValueError()
        self.fire(FIRST)
        self.assertNotIn("https://www.figma.com", self.post.call_args.args[-1])
        self.upload.assert_not_called()

    def test_AX_FIG_04_uncertain(self):
        self.client.write.side_effect = TimeoutError()
        self.fire(FIRST)
        with self.j.transaction() as db:
            db.execute("UPDATE messages SET state='queued'")
        handle(self.b, FIRST, command(FIRST, IDS), self.post, "", self.upload)
        self.client.write.assert_called_once()
        self.upload.assert_not_called()

    def test_AX_FIG_04_credentials(self):
        path = self.root / "file.json"
        path.write_text(json.dumps({"file_key": "ax987"}))
        path.chmod(0o600)
        self.assertEqual(bound_file(path), "ax987")
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            bound_file(path)
        self.assertEqual(obj({"content": [{"type": "text", "text": '{"node":"1:2"}'}]}), {"node": "1:2"})
        with self.assertRaises(ValueError):
            obj({"isError": True, "content": [{"type": "text", "text": "{}"}]})

    def test_AX_FIG_04_recovery_only_once(self):
        from .recovery import prepare, publish

        self.j.receive(FIRST)
        self.assertFalse(prepare(self.b, FIRST, IDS, (self.plan.return_value, "test")))
        with self.j.transaction() as db:
            db.execute("UPDATE messages SET state='done',draft=''")
            db.execute(
                "INSERT INTO jobs VALUES(?,?,?)", (FIRST.ts, "agent", json.dumps(dict(roles=["ux"])))
            )
            db.execute(
                "INSERT INTO runs VALUES(?,?,?)",
                (FIRST.ts, json.dumps({"ux": {"error": "ValueError"}}), "posted"),
            )
        self.assertFalse(
            prepare(self.b, replace(FIRST, user="U999"), IDS, (self.plan.return_value, "test"))
        )
        self.assertTrue(prepare(self.b, FIRST, IDS, (self.plan.return_value, "test")))
        self.assertFalse(prepare(self.b, FIRST, IDS, (self.plan.return_value, "test")))
        self.post.assert_not_called()
        self.assertEqual(publish(self.j, FIRST, self.post, self.upload), "posted")
        self.assertFalse(publish(self.j, FIRST, self.post, self.upload))
        self.post.assert_called_once()
        self.upload.assert_called_once()

    def test_AX_FIG_03_clickable_link(self):
        from team.slack import _Session

        socket = Mock()
        bot = _Session(TEAM, CHANNEL, "U89", socket)
        url = "https://www.figma.com/design/Ax001?node-id=12-13"
        bot.post(FIRST, "AX UX · Figma v1 · 편집 가능한 디자인\n" + url + "\n\n<!channel> <@U120>")
        args = socket.web_client.chat_postMessage.call_args.kwargs
        self.assertIn("<" + url + "|Figma에서 열기>", args["text"])
        self.assertTrue(args["mrkdwn"])
        self.assertFalse(args["unfurl_links"])
        self.assertNotIn("<!", args["text"])
        self.assertNotIn("<@", args["text"])
        self.assertEqual(args["thread_ts"], FIRST.thread)

    def test_AX_FIG_01_no_implicit_writes(self):
        for request in [
            "“Figma에서 시안을 만들어줘”라고 했는데 왜 실패했어?",
            "Figma로 작성해줘 라는 명령의 뜻이 뭐야?",
            "Figma에서 로그인 화면 만드는 방법을 설명해줘",
            "Figma 수정 요청 메일을 작성해줘",
            "Figma 문서를 분석해서 보고서를 작성해줘",
            "Figma로 화면 만들어줘라고 했는데 왜 안 됐어?",
            '"Figma로 시안을 만들어줘"라는 문구를 번역해줘',
            "Figma에서 취소 버튼을 만들어줘 라는 예시를 설명해줘",
            "[피그마 수정] <https://www.figma.com/design/DifferentFile> 제목 변경",
            "Figma 자료를 참고해 기획 문서를 작성해줘",
        ]:
            with self.subTest(request=request):
                self.assertIsNone(command(replace(FIRST, text="<@U89> " + request), IDS))
        for request in (
            "Figma로 화면 만들어줘. 첨부 없이",
            "피그마로 취소 버튼이 있는 화면을 만들어줘",
            "피그마에서 취소 버튼을 삭제하고 만들어줘",
        ):
            self.assertEqual(command(replace(FIRST, text="<@U89> " + request), IDS)[0], "design")

    def test_AX_FIG_04_retry_planning_only(self):
        from .planner import plan

        self.b.model.side_effect = [TimeoutError(), json.dumps(self.plan.return_value)]
        with patch("team.design.planner.Context") as ctx:
            ctx.return_value.initial.return_value = "{}"
            self.assertEqual(plan(self.b, FIRST, None)["width"], 390)
        self.assertEqual(self.b.model.call_count, 2)

    def test_AX_FIG_04_check_conflict(self):
        self.fire(FIRST)
        self.client.read.return_value = {"node": "12:13", "width": 410, "height": 680}
        self.fire(replace(FIRST, ts="1234567891.000002", text="<@U89> [피그마 수정] 문구 변경"))
        self.client.write.assert_called_once()
        self.assertIn("변경", self.post.call_args.args[-1])

    def test_AX_FIG_03_upload_uncertain(self):
        self.upload.side_effect = RuntimeError()
        self.fire(FIRST)
        self.assertEqual(self.upload.call_count, 1)
        self.assertIn("미리보기 전송 여부", self.post.call_args.args[-1])

    def test_AX_FIG_03_capture_race(self):
        self.client.read.side_effect = [
            self.client.read.return_value,
            {"node": "12:13", "width": 400, "height": 680},
        ]
        self.fire(FIRST)
        self.upload.assert_not_called()
        self.assertNotIn("https://", self.post.call_args.args[-1])

    def test_AX_FIG_01_actual_router(self):
        from team.dispatch import dispatch
        from team.ledger import Ledger

        m = replace(FIRST, text="<@U89> 이 서비스의 화면을 figma를 사용해서 여러가지 안을 제시해줘.")
        self.j.receive(m)
        dispatch(self.b, m, IDS, self.post)
        pending = Ledger(self.j).pending()
        self.assertEqual(pending, (m, ("design", "create")))
        self.b.model.assert_not_called()
        handle(self.b, *pending, self.post, "", self.upload)
        self.post.assert_called_once()
        self.upload.assert_called_once()
        self.assertIsNone(Ledger(self.j).pending())

    def test_AX_FIG_07_proto_revisions_preserve_previous(self):
        from .client import FigmaQuota
        from .flow import EXAMPLE

        self.plan.return_value = EXAMPLE
        proto = replace(FIRST, text="<@U89> [피그마 프로토타입] 학습 진단")
        current = {
            "node": "8:2",
            "ids": ["8:2", "8:30", "8:49"],
            "snapshot": {"screens": []},
            "tree": EXAMPLE,
        }
        with patch(
            "team.design.prototype.draw", return_value=(current, self.client.capture.return_value)
        ) as draw:
            self.fire(proto)
            self.assertIn(
                "https://www.figma.com/proto/Ax001/AX-UX?node-id=8-2", self.post.call_args.args[-1]
            )
            with patch("team.design.prototype.read", return_value={"screens": [{}]}) as read:
                self.fire(
                    replace(FIRST, ts="1234567892.000001", text="<@U89> [피그마 수정] 다음 단계 추가")
                )
                self.assertIn("기존 프레임", self.post.call_args.args[-1])
                read.assert_called_once()
            draw.assert_called_once()
        with patch("team.design.prototype.draw", side_effect=FigmaQuota):
            self.fire(replace(proto, ts="1234567893.000001", thread="1234567893.000001"))
            self.assertIn("한도", self.post.call_args.args[-1])
            self.upload.assert_called_once()
