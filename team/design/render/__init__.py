"""Generate bounded Figma Plugin API programs; verify the independent readback."""

import json
import math
import re
from pathlib import Path

from .schema import EXAMPLE, GUIDE, require, validate

__all__ = ["EXAMPLE", "GUIDE", "validate", "verify", "write_script", "read_script"]

_SNAPSHOT = Path(__file__).with_name("snapshot.txt").read_text()
_FONTS = Path(__file__).with_name("fonts.txt").read_text()
_BUILD = Path(__file__).with_name("build.txt").read_text()
_WRITE = _FONTS + Path(__file__).with_name("write.txt").read_text().replace("/*BUILD*/", _BUILD)


def _id(value):
    require(isinstance(value, str) and re.fullmatch(r"[0-9]+:[0-9]+", value))
    return value


def read_script(node_id):
    return _SNAPSHOT + f'return snapshot(await figma.getNodeByIdAsync("{_id(node_id)}"));'


def write_script(tree, previous, tag):
    require(isinstance(tag, str) and tag.startswith("AX UX") and len(tag) <= 100)
    old = None
    if previous is not None:
        require(isinstance(previous, dict))
        old = previous.get("snapshot")
        verify(previous.get("tree"), old, previous.get("node"))
    data = json.dumps([validate(tree), old, tag], separators=(",", ":"), allow_nan=False)
    return "const [tree,previous,tag] = " + data + ";\n" + _SNAPSHOT + _WRITE


def _near(a, b):
    return abs(a - b) <= 1.1


def _font(item, font):
    size = item["size"]
    require(len(font) == 7 and font[0] == size and font[1])
    require(font[2] == ("Bold" if item["bold"] else "Regular"))
    require(font[3] == item["align"].upper() and font[4] == "HEIGHT")
    require(font[5] == math.ceil(size * 1.46) and font[6] == 0)


def _check(tree, snap, node):
    require(isinstance(snap, dict) and snap["node"] == _id(node))
    _id(snap["page"])
    rows = snap["rows"]
    require(isinstance(rows, list) and 1 <= len(rows) <= 48)
    seen = set()

    def visit(item, parent, wanted_width):
        index = len(seen)
        row = rows[index]
        require(isinstance(row, list))
        key, pid, kind, name, x, y, w, h, content, fill, attrs = row
        require(isinstance(key, str) and re.fullmatch(r"(?:I[0-9]+:[0-9]+;)?[0-9]+:[0-9]+", key))
        require(key not in seen and pid == parent and isinstance(attrs, list))
        seen.add(key)
        require(all(type(v) in (float, int) and math.isfinite(v) for v in [x, y, w, h]))
        require(w > 0 and h > 0 and _near(w, wanted_width) and h <= 8000)
        if index == 0:
            require(key == node and name.startswith("AX UX") and name.endswith(" · " + item["name"]))
            require((w, h) == (snap["width"], snap["height"]))
        if "text" in item:
            require(kind == "TEXT" and content == item["text"] and fill == item["color"])
            _font(item, attrs)
            require(h >= attrs[5] - 1)
        else:
            require(kind == "FRAME" and (index == 0 or name == item["name"]) and fill == item.get("bg"))
            check_frame(item, index, w, h, attrs)
        return x, y, w, h

    def check_frame(item, index, w, h, attrs):
        row = item["dir"] == "row"
        pad, gap = item["pad"], item["gap"]
        expected = ["HORIZONTAL" if row else "VERTICAL", gap, *([pad] * 4), item["radius"], False]
        require(attrs == expected)
        cols = len(item["children"]) if row else 1
        width = (w - 2 * pad - (cols - 1) * gap) / cols
        edge = pad
        for child in item["children"]:
            x, y, cw, ch = visit(child, index, width)
            require(x >= pad - 1 and y >= pad - 1 and x + cw <= w - pad + 1 and y + ch <= h - pad + 1)
            require(_near(x if row else y, edge))
            edge = (x + cw if row else y + ch) + gap

    visit(tree, -1, tree["width"])
    require(len(seen) == len(rows))


def verify(tree, snapshot, node_id):
    try:
        _check(validate(tree), snapshot, node_id)
    except (IndexError, AttributeError, KeyError, TypeError, OverflowError) as exc:
        raise ValueError("invalid canvas snapshot") from exc
