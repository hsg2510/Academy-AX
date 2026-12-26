"""Interaction semantics are validated before writing any remote node."""

import unittest
from copy import deepcopy

from . import EXAMPLE, PALETTE, lower, validate_flow


def flow(*destinations):
    return {
        "screens": [
            {"name": f"화면 {i}", "width": 390, "children": [{"button": "이동", "to": target}]}
            for i, target in enumerate(destinations, 1)
        ]
    }


class FlowSchema(unittest.TestCase):
    def test_AX_FIG_05_reach_and_return(self):
        for bad in (flow(), flow(1), flow(2, 1, 2), flow(2, 3, 2), flow(2, 3, 4, 5, 6, 1)):
            with self.subTest(flow=bad), self.assertRaises(ValueError):
                validate_flow(bad)
        self.assertEqual(len(validate_flow(flow(2, 3, 4, 5, 1))["screens"]), 5)
        branched = flow(2, 1, 2)
        branched["screens"][0]["children"].append({"button": "분기", "to": 3})
        validate_flow(branched)

    def test_AX_FIG_05_destination_contract(self):
        for value in (False, 0, 1, 2.0, "https://example.com", 3, {}, None):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_flow(flow(value, 1))
        for leaf in ({"text": "버튼 없음"}, {"button": "누락"}, {"button": " ", "to": 2}):
            data = flow(2, 1)
            data["screens"][0]["children"] = [leaf]
            with self.assertRaises(ValueError):
                validate_flow(data)

    def test_AX_FIG_06_button_preorder_and_tokens(self):
        screen = {
            "name": "첫 화면",
            "width": 390,
            "children": [
                {"text": "안내", "color": "accent"},
                {
                    "name": "동작",
                    "children": [{"button": "다음"}, {"button": "취소", "variant": "secondary"}],
                },
                {"button": "추가"},
            ],
        }
        normalized = validate_flow({"screens": [screen]})["screens"][0]
        self.assertEqual(normalized["bg"], PALETTE["surface"])
        self.assertEqual(normalized["children"][0]["color"], "#115E59")
        tree, buttons = lower(normalized)
        self.assertEqual(list(buttons), [3, 5, 7])
        self.assertEqual(buttons[3], {"button": "다음", "variant": "primary"})
        secondary = tree["children"][1]["children"][1]
        self.assertEqual(secondary["name"], "Button/secondary")
        self.assertEqual(secondary["bg"], PALETTE["tint"])
        self.assertEqual(secondary["children"][0]["color"], PALETTE["accent"])

    def test_AX_FIG_06_reject_untrusted_assets(self):
        for extra in (
            {"variant": "other"},
            {"componentKey": "not allowed"},
            {"code": "fetch()"},
            {"color": "accent"},
            {"variant": []},
            {"to": False},
        ):
            invalid = flow(2, 1)
            invalid["screens"][0]["children"][0].update(extra)
            with self.assertRaises(ValueError):
                validate_flow(invalid)
        for bad in (
            {"bg": "#123456"},
            {"bg": "muted", "children": [{"text": "대비 부족"}]},
            {"bg": []},
            {"fileKey": "x"},
        ):
            with self.assertRaises(ValueError):
                lower(dict({"name": "테스트", "width": 390, "children": [{"text": "확인"}]}, **bad))
        with self.assertRaises(ValueError):
            validate_flow(dict(flow(2, 1), script="unsupported"))

    def test_AX_FIG_07_normalized_example_is_stable(self):
        original = deepcopy(EXAMPLE)
        normalized = validate_flow(original)
        self.assertEqual(len(normalized["screens"]), 3)
        self.assertEqual(normalized, validate_flow(normalized))
        self.assertEqual(EXAMPLE, original)
        for screen in normalized["screens"]:
            self.assertTrue(lower(screen)[1])

    def test_AX_FIG_07_expanded_node_limit(self):
        full = flow(2, 3, 1)
        for screen in full["screens"]:
            screen["children"] *= 15
        with self.assertRaises(ValueError):
            validate_flow(full)
        for screen in full["screens"]:
            screen["children"].pop()
        validate_flow(full)
