import unittest
from unittest.mock import Mock

from .library import PALETTE, check, install


class Assets(unittest.TestCase):
    def test_AX_FIG_06_catalog(self):
        asset = dict(
            file="Team123",
            components={"primary": "8:1", "secondary": "8:2"},
            colors={k: "VariableID:8:" + str(i + 1) for i, k in enumerate(PALETTE)},
        )
        check(asset, "Team123")
        for invalid in (
            dict(asset, file="Another"),
            dict(asset, components={}),
            dict(asset, colors={}),
            dict(asset, components={"primary": "7:1", "secondary": "7:1"}),
        ):
            with self.assertRaises(ValueError):
                check(invalid, "Team123")

    def test_AX_FIG_06_reject_remote_code(self):
        canvas = Mock()
        with self.assertRaises(ValueError):
            install(canvas, {"components": {"primary": "prompt()"}})
        canvas.server.tool.assert_not_called()

    def test_AX_FIG_07_no_faked_reactions(self):
        from .prototype import verify_links

        ids = ["4:2", "4:8"]
        frames = [
            {
                "node": node,
                "rows": [[node, 0, None, None, None, None, None, None, None, "#115E59"]],
                "bindings": ["VariableID:1:1"],
                "instances": [[0, "9:2", ids[1 - i]]],
            }
            for i, node in enumerate(ids)
        ]
        assets = {"components": {"primary": "9:2"}, "colors": {"accent": "VariableID:1:1"}}
        buttons = {0: dict(variant="primary", to=2)}
        verify_links(frames[0], buttons, ids, assets)
        for change in (
            dict(instances=[]),
            dict(instances=[[0, "9:2", "0:7"]]),
            dict(instances=[[0, "1:3", "4:8"]]),
            dict(bindings=[None]),
        ):
            with self.assertRaises(ValueError):
                verify_links(dict(frames[0], **change), buttons, ids, assets)

    def test_AX_FIG_05_slack_route(self):
        import json
        from dataclasses import replace
        from unittest.mock import patch

        from team.slack import _Session
        from team.work import command

        from .flow import EXAMPLE
        from .planner import plan
        from .test_flow import FIRST, IDS

        m = replace(FIRST, text="<@U89> [피그마 프로토타입] 진단에서 저장까지")
        self.assertEqual(command(m, IDS), ("design", "create"))
        self.assertEqual(
            command(replace(m, text="<@U89> [피그마 수정] 프로토타입으로 바꿔줘"), IDS),
            ("design", "edit"),
        )
        with (
            patch("team.design.planner.Context") as ctx,
            patch("team.design.planner.linked", return_value={}),
        ):
            ctx.return_value.initial.return_value = "{}"
            b = Mock()
            b.model.return_value = json.dumps(EXAMPLE)
            self.assertEqual(len(plan(b, m, None)["screens"]), 3)
        socket = Mock()
        bot = _Session(m.team, m.channel, "U89", socket)
        url = "https://www.figma.com/proto/Team123/AX-UX?node-id=8-2&starting-point-node-id=8%3A2"
        bot.post(
            m,
            "AX UX · Figma v1 · 편집 가능한 디자인\nhttps://www.figma.com/design/Team123?node-id=8-2\n"
            + url
            + "\n",
        )
        self.assertIn("|프로토타입 재생>", socket.web_client.chat_postMessage.call_args.kwargs["text"])

    def test_AX_FIG_07_quota_no_write(self):
        from .client import FigmaQuota, obj

        with self.assertRaises(FigmaQuota):
            obj(
                dict(
                    isError=True,
                    content=[
                        dict(
                            type="text",
                            text="You've reached the Figma MCP tool call limit on the Starter plan.",
                        )
                    ],
                )
            )

    def test_AX_FIG_07_all_screens_checked(self):
        from unittest.mock import patch

        from .flow import EXAMPLE, validate_flow
        from .prototype import draw
        from .test_flow import FIRST

        data = validate_flow(EXAMPLE)
        canvas = Mock()
        canvas.key = "Team123"
        snapshots = dict(screens=[dict(node=n) for n in ["1:1", "1:2", "1:3"]])
        with (
            patch("team.design.prototype.load"),
            patch("team.design.prototype.write_program", return_value="fixed"),
            patch("team.design.prototype.execute", return_value={"ids": ["1:1", "1:2", "1:3"]}) as write,
            patch("team.design.prototype.read", side_effect=[snapshots, {"screens": []}]),
            patch("team.design.prototype.verify_all") as verify,
        ):
            with self.assertRaises(ValueError):
                draw(canvas, Mock(), FIRST, 1, None, data)
        verify.assert_called_once()
        write.assert_called_once()
        self.assertEqual(canvas.capture.call_count, 3)

    def test_AX_FIG_06_static_design_system(self):
        from dataclasses import replace
        from unittest.mock import patch

        from team.work import command

        from .planner import plan
        from .test_flow import FIRST, IDS

        m = replace(FIRST, text="<@U89> [피그마 디자인 시스템] 시작 화면")
        self.assertEqual(command(m, IDS), ("design", "create"))
        model = Mock()
        model.model.return_value = (
            '{"screens":[{"name":"로그인","width":420,"children":[{"button":"시작"}]}]}'
        )
        with (
            patch("team.design.planner.Context") as context,
            patch("team.design.planner.linked", return_value={}),
        ):
            context.return_value.initial.return_value = "{}"
            self.assertEqual(len(plan(model, m, None)["screens"]), 1)

    def test_AX_FIG_06_no_button_lookalike(self):
        from .flow import validate_flow

        with self.assertRaises(ValueError):
            validate_flow(
                dict(
                    screens=[
                        dict(
                            name="메인",
                            width=390,
                            children=[dict(name="버튼", children=[{"text": "계속하기"}])],
                        )
                    ]
                )
            )

    def test_AX_FIG_05_direct_prototype(self):
        from dataclasses import replace

        from team.work import command

        from .test_flow import FIRST, IDS

        for req in ("피그마 프로토타입 만들어줘", "Figma 디자인 시스템으로 상담 화면 만들어줘"):
            self.assertEqual(command(replace(FIRST, text="<@U89> " + req), IDS), ("design", "create"))
        self.assertIsNone(command(replace(FIRST, text="<@U89> 피그마 프로토타입을 설명해줘"), IDS))
