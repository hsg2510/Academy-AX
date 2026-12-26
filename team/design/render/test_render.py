"""AX-FIG-02/03 exercise the generated JavaScript against a detached Plugin API double."""

import json
import subprocess
import unittest
from copy import deepcopy
from pathlib import Path

from . import EXAMPLE, read_script, validate, verify, write_script


def simulate(*actions):
    script = Path(__file__).with_name("fake.txt").read_text()
    proc = subprocess.run(
        ["node", "-e", script],
        input=json.dumps(actions),
        capture_output=True,
        text=True,
        timeout=6,
        check=True,
    )
    return json.loads(proc.stdout)


class Design(unittest.TestCase):
    def test_AX_FIG_02_tree_contract(self):
        for bad in (
            None,
            {},
            dict(EXAMPLE, script="alert(1)"),
            dict(EXAMPLE, width=True),
            dict(EXAMPLE, bg="#000"),
            dict(EXAMPLE, children=[{"text": " ", "size": 14}]),
            dict(EXAMPLE, children=[{"text": "lost", "color": "#FAFAFA"}], bg="#FFFFFF"),
            dict(EXAMPLE, children=[{"text": "x"}] * 100),
        ):
            with self.subTest(bad=str(bad)[:60]), self.assertRaises(ValueError):
                validate(bad)

    def test_AX_FIG_02_render_edit_protect(self):
        new = write_script(EXAMPLE, None, "AX UX · v1")
        read = read_script("1:1")
        first = simulate(new, read)
        self.assertEqual(first[0]["node"], "1:1")
        snap = first[1]
        self.assertEqual(first[0]["createdNodeIds"], [row[0] for row in snap["rows"]])
        verify(EXAMPLE, snap, "1:1")
        original = dict(node="1:1", tree=EXAMPLE, snapshot=snap)
        updated = json.loads(json.dumps(EXAMPLE, ensure_ascii=False).replace("시작하기", "로그인하기"))
        change = write_script(updated, original, "AX UX · v2")
        next_node = simulate(new, change, read)
        self.assertEqual(next_node[2], snap)
        verify(
            updated, simulate(new, change, read_script(next_node[1]["node"]))[2], next_node[1]["node"]
        )
        for edit in ("n.name='Human'", "n.x+=4", "n.children[0].visible=false"):
            conflict = simulate(new, "const n=figma.currentPage.children[0];" + edit, change)
            self.assertEqual(conflict[2], {"error": "AX_CONFLICT", "count": 1})

    def test_AX_FIG_02_no_script_from_snapshot_or_identifier(self):
        for bad in ('1:2");throw 1;//', "12-3", None):
            with self.assertRaises(ValueError):
                read_script(bad)
        with self.assertRaises(ValueError):
            write_script(EXAMPLE, {"tree": EXAMPLE, "node": "1:1", "snapshot": {}}, "AX UX · v2")

    def test_AX_FIG_03_web_rows_and_inert_text(self):
        value = '안녕! ` \\" ${throw new Error()} </script> ☺'
        tree = dict(
            name="Web",
            dir="row",
            width=1200,
            children=[{"text": value}, {"name": "Right", "children": [{"text": "Good morning"}]}],
        )
        _, snap = simulate(write_script(tree, None, "AX UX · v1"), read_script("1:1"))
        verify(tree, snap, "1:1")
        for index, field, invalid in (
            (0, 0, "1:99"),
            (1, 0, "1:1"),
            (1, 1, 99),
            (1, 5, -5),
            (1, 6, 8000),
            (2, 4, 10),
            (1, 8, "wrong"),
            (1, 9, "#FFFFFF"),
            (1, 10, []),
        ):
            broken = deepcopy(snap)
            broken["rows"][index][field] = invalid
            with self.assertRaises(ValueError):
                verify(tree, broken, "1:1")
