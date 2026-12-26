"""Build only a validated, closed set of screens. Re-read native reactions before sharing."""

import json

from .flow import PALETTE, lower, validate_flow
from .library import ASSETS, execute, load
from .render import _BUILD, _FONTS, _SNAPSHOT, _id, verify
from .render.schema import require

_INSPECT = _SNAPSHOT + (ASSETS / "inspect.txt").read_text()
_DRAW = (ASSETS / "draw.txt").read_text().replace("/*BUILD*/", _BUILD)


def _compile(screen):
    classic, buttons = lower(screen)
    todo = [classic]
    index = 0
    while todo:
        node = todo.pop()
        if index in buttons:
            node["axButton"] = buttons[index]
        todo.extend(reversed(node.get("children", [])))
        index += 1
    return classic


def write_program(data, old, tag, assets):
    trees = [_compile(s) for s in validate_flow(data)["screens"]]
    require(isinstance(tag, str) and tag.startswith("AX UX") and len(tag) <= 100)
    tokens = {value: assets["colors"][k] for k, value in PALETTE.items()}
    args = [trees, old, tag, tokens, assets["components"]]
    params = json.dumps(args, separators=(",", ":"), allow_nan=False)
    return "const [trees,previous,tag,tokens,components]=" + params + ";\n" + _INSPECT + _FONTS + _DRAW


def read(canvas, ids):
    require(
        isinstance(ids, list)
        and 1 <= len(ids) <= 5
        and all(_id(k) for k in ids)
        and len(set(ids)) == len(ids)
    )
    return execute(canvas, _INSPECT + "return await readFlow(" + json.dumps(ids) + ");")


def verify_links(frame, buttons, ids, assets):
    by_hex = {PALETTE[k]: v for k, v in assets["colors"].items()}
    require(frame["bindings"] == [by_hex[row[9]] if row[9] else None for row in frame["rows"]])
    expected = []
    for i, b in buttons.items():
        target = ids[b["to"] - 1] if "to" in b else None
        expected.append([i, assets["components"][b["variant"]], target])
    require(frame["instances"] == expected)


def verify_all(data, snapshot, ids, assets):
    screens = validate_flow(data)["screens"]
    frames = snapshot["screens"]
    require(len(screens) == len(frames) == len(ids))
    for screen, frame, node in zip(screens, frames, ids):
        classic, buttons = lower(screen)
        verify(classic, frame, node)
        verify_links(frame, buttons, ids, assets)
        require(frame["page"] == frames[0]["page"])


def draw(canvas, history, m, version, previous, data):
    history.stage(m, "library")
    assets = load(canvas.key)
    old = previous["snapshot"] if previous else None
    code = write_program(data, old, f"AX UX · v{version} · {m.ts}", assets)
    history.stage(m, "writing", file=canvas.key, version=version)
    ids = execute(canvas, code, True)["ids"]
    history.stage(m, "checking", node=_id(ids[0]))
    snapshot = read(canvas, ids)
    verify_all(data, snapshot, ids, assets)
    history.stage(m, "capturing")
    previews = [canvas.capture(node, screen) for node, screen in zip(ids, snapshot["screens"])]
    require(read(canvas, ids) == snapshot)
    history.stage(m, "saving")
    return dict(node=ids[0], ids=ids, snapshot=snapshot, tree=data), previews[0]


def player(key, node):
    start = _id(node)
    return (
        f"https://www.figma.com/proto/{key}/AX-UX?node-id="
        + start.replace(":", "-")
        + "&starting-point-node-id="
        + start.replace(":", "%3A")
    )
