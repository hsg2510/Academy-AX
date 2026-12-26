"""Compile a bounded flow into classic layouts and typed component slots."""

from ..render import validate
from .example import EXAMPLE

__all__ = ["EXAMPLE", "GUIDE", "PALETTE", "lower", "validate_flow"]

PALETTE = {
    "surface": "#FFFFFF",
    "ink": "#172723",
    "accent": "#115E59",
    "tint": "#E6F5F1",
    "muted": "#475C54",
    "canvas": "#E9EEF4",
    "violet": "#5040A5",
    "warning": "#934009",
}

GUIDE = """설명이나 코드 펜스 없이 {"screens":[화면 객체,...]} 형태의 JSON 하나만 반환한다.
프로토타입은 2~5개 화면, 디자인 시스템만 적용한 정적 디자인은 1개 화면이다. 첫 화면이 시작점이다.
예시 {"screens":[{"name":"진단","width":390,"pad":24,"children":[{"text":"진단 결과","size":28,"bold":true},{"button":"상담지 보기","to":2}]},{"name":"상담지","width":390,"pad":24,"children":[{"text":"학습 상담지","size":28,"bold":true},{"button":"진단으로 돌아가기","variant":"secondary","to":1}]}]}.
화면에는 name, width(320~1920), children(1~20개)을 넣는다. 내부 프레임은 name과 children을 쓰고 width는 생략한다.
프레임 선택 필드는 dir(column 또는 균등폭 row), pad, gap, radius(각 0~96 정수), bg다. 텍스트는 text(1~500자), 선택 필드는 size(12~72 정수), bold(불린), color, align(left/center/right)이다.
버튼은 {"button":"저장하기","variant":"primary","to":2} 형태로만 작성한다. variant는 primary(기본) 또는 secondary다. to는 클릭 시 이동할 다른 화면의 1부터 시작하는 정수 번호다. 정적 화면에서는 to를 생략한다. 프로토타입에서는 모든 화면에 버튼을 배치하고 첫 화면에서 모든 화면에 도달한 뒤 첫 화면으로 돌아올 수 있게 연결한다.
bg, color에 쓸 수 있는 색상은 surface(흰색), ink(본문), accent(짙은 청록), tint(옅은 청록), muted(부가 설명), canvas(옅은 회청색), violet(보라), warning(갈색)뿐이다. 밝은 배경에는 진한 글자, 짙은 배경에는 surface를 써서 4.5 이상의 명암비를 유지한다.
다른 필드, 파일 키, 코드, 외부 이동은 금지한다. 각 버튼은 노드 2개로 센다. 한 화면당 최대 48개, 합계 90개, 뿌리부터 7단계 이내다. 간결하고 실제 조작 가능한 문구와 상태를 쓰고, 화면 간 정보와 시각 체계를 일관되게 유지한다."""


def _require(condition):
    if not condition:
        raise ValueError("invalid design flow")


def _color(value):
    _require(isinstance(value, str))
    color = PALETTE.get(value, value.upper())
    _require(color in PALETTE.values())
    return color


def _button(item):
    _require(set(item) <= {"button", "variant", "to"})
    variant = item.get("variant", "primary")
    _require(variant in ("primary", "secondary"))
    if "to" in item:
        _require(type(item["to"]) is int and 1 <= item["to"] <= 5)
    primary = variant == "primary"
    return dict(
        name="Button/" + variant,
        pad=14,
        gap=0,
        radius=12,
        bg=PALETTE["accent" if primary else "tint"],
        children=[
            dict(
                text=item["button"],
                bold=True,
                size=16,
                align="center",
                color=PALETTE["surface" if primary else "accent"],
            )
        ],
    )


def lower(screen):
    """Preorder indices match the expanded frame and text rows in the Figma snapshot."""
    buttons = {}
    count = 0

    def visit(item, depth):
        nonlocal count
        _require(isinstance(item, dict) and depth <= 7 and count < 48)
        index = count
        count += 1
        if "button" in item:
            frame = _button(item)
            buttons[index] = dict(item, variant=item.get("variant", "primary"))
            count += 1
            return frame
        node = dict(item)
        for key in ("bg", "color"):
            if key in item:
                node[key] = _color(item[key])
        if "children" in item:
            children = item["children"]
            _require(isinstance(children, list) and 1 <= len(children) <= 20)
            node["children"] = [visit(child, depth + 1) for child in children]
        return node

    return validate(visit(screen, 1)), buttons


def _restore(tree, buttons):
    """Keep normalized defaults without exposing generated instance children to the model."""
    count = 0

    def visit(item):
        nonlocal count
        index = count
        count += 1
        if index in buttons:
            count += 1
            return buttons[index]
        if "children" not in item:
            return item
        return dict(item, children=[visit(child) for child in item["children"]])

    return visit(tree), count


def _check_paths(edges):
    for start in edges:
        seen = set()
        todo = {start}
        while todo:
            here = todo.pop()
            seen.add(here)
            todo.update(edges[here] - seen)
        _require(len(seen) == len(edges))


def validate_flow(data):
    """Validate one static design or a strongly connected graph of interactive screens."""
    _require(isinstance(data, dict) and set(data) == {"screens"})
    screens = data["screens"]
    _require(isinstance(screens, list) and 1 <= len(screens) <= 5)
    normalized = []
    edges = {}
    count = 0
    for number, screen in enumerate(screens, 1):
        tree, buttons = lower(screen)
        compact, total = _restore(tree, buttons)
        count += total
        _require(count <= 90)
        normalized.append(compact)
        targets = {item.get("to") for item in buttons.values()}
        if len(screens) == 1:
            _require(targets == {None})
        else:
            _require(
                bool(targets) and number not in targets and targets <= set(range(1, len(screens) + 1))
            )
            edges[number] = targets
    _check_paths(edges)
    return {"screens": normalized}
