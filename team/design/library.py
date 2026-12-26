"""Local operator provisioning. Models see semantic names, never asset keys."""

import json
import re
from pathlib import Path

from ..vault import write
from .client import HOME, NODE, _private, connect, obj
from .flow import PALETTE

ASSETS = Path(__file__).with_name("assets")
CATALOG = HOME / "library.json"
VAR = re.compile(r"VariableID:[0-9]+:[0-9]+")
KEY = re.compile("[a-fA-F0-9]{40}")


def _validate_assets(asset, keys=False):
    for kind, names, pattern in (
        ("components", {"primary", "secondary"}, NODE),
        ("colors", set(PALETTE), VAR),
    ):
        values = asset.get(kind)
        match = KEY if keys else pattern
        if (
            not isinstance(values, dict)
            or set(values) != names
            or not all(isinstance(v, str) and match.fullmatch(v) for v in values.values())
            or len(set(values.values())) != len(names)
        ):
            raise ValueError("invalid library asset mapping")


def check(asset, key):
    if asset.get("file") != key:
        raise ValueError("different Figma file")
    _validate_assets(asset)
    return asset


def load(key):
    _private(CATALOG)
    return check(json.loads(CATALOG.read_text()), key)


def execute(canvas, code, write_mode=False):
    return obj(
        canvas.server.tool(
            "use_figma",
            **canvas.target,
            code=code,
            description="AX UX · 디자인 시스템과 화면 연결"
            if write_mode
            else "AX UX · 인스턴스와 화면 전환 검증",
            skillNames="figma-use,figma-generate-design" if write_mode else "figma-use",
        )
    )


def install(canvas, source=None):
    if source is not None:
        if not isinstance(source, dict) or set(source) != {"colors", "components"}:
            raise ValueError("expected explicit asset keys")
        _validate_assets(source, True)
    script = (
        "const [palette,source]="
        + json.dumps([PALETTE, source])
        + ";\n"
        + (ASSETS / "library.txt").read_text()
    )
    result = execute(canvas, script, True)
    return check(
        dict(
            file=canvas.key,
            colors=result["colors"],
            components=result["components"],
            sheet=result.get("sheet"),
            published=source is not None,
        ),
        canvas.key,
    )


def provision(mapping=None):
    source = None
    if mapping:
        _private(mapping)
        source = json.loads(mapping.read_text())
        if not source:
            raise ValueError("empty library")
    with connect() as canvas:
        asset = install(canvas, source)
        write(CATALOG, json.dumps(asset))
        return dict(
            sheet=asset["sheet"],
            published=asset["published"],
            components=len(asset["components"]),
            colors=len(asset["colors"]),
        )
