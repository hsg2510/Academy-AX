"""Only declarative values cross the model-to-canvas boundary."""

import re

EXAMPLE = {
    "name": "로그인",
    "width": 390,
    "bg": "#FAFAF7",
    "pad": 26,
    "gap": 28,
    "children": [
        {"text": "ACADEMY   /   AX", "size": 14, "bold": True, "color": "#155747"},
        {
            "name": "소개",
            "gap": 10,
            "children": [
                {"text": "다시 만나 반가워요", "size": 30, "bold": True},
                {
                    "text": "계정으로 로그인하고 오늘의 수업을 이어가세요.",
                    "size": 15,
                    "color": "#4B5653",
                },
            ],
        },
        {
            "name": "로그인 정보",
            "gap": 12,
            "children": [
                {"text": "이메일", "size": 14, "bold": True},
                {
                    "name": "이메일 입력",
                    "pad": 16,
                    "bg": "#ECEFEA",
                    "radius": 12,
                    "children": [{"text": "name@example.com", "color": "#475C54"}],
                },
                {"text": "비밀번호", "size": 14, "bold": True},
                {
                    "name": "비밀번호 입력",
                    "pad": 16,
                    "bg": "#ECEFEA",
                    "radius": 12,
                    "children": [{"text": "비밀번호 입력", "color": "#475C54"}],
                },
            ],
        },
        {
            "name": "로그인 버튼",
            "bg": "#155747",
            "pad": 18,
            "radius": 14,
            "children": [{"text": "시작하기", "bold": True, "color": "#FFFFFF", "align": "center"}],
        },
        {"text": "비밀번호를 잊으셨나요?", "color": "#155747", "size": 14, "align": "center"},
    ],
}

GUIDE = """요청한 화면을 바로 편집 가능한 Figma 레이어로 설계한다. 설명, 코드 펜스 없이 JSON 객체 하나만 출력한다.
루트 예시 {"name":"로그인","width":390,"pad":24,"gap":20,"children":[{"text":"로그인","size":30,"bold":true},{"name":"CTA","bg":"#125344","radius":12,"pad":16,"children":[{"text":"시작하기","color":"#FFFFFF","align":"center"}]}]}.
프레임 필수 필드는 name과 children(1~20개), 루트만 width(정수 320~1920)도 필수. 선택 필드는 dir(column 또는 row, 행이면 균등폭), pad(기본 0), gap(기본 12), radius(기본 0), bg(루트 흰색, 하위 투명). 간격·패딩·반경은 0~96 정수. 높이는 자동.
텍스트는 text(1~500자) 필수, 선택 필드는 size(12~72 정수, 기본 16), bold(boolean), align(left/center/right), color(기본 #172723). 색은 #RRGGBB. 배경 대비 4.5 이상. 다른 필드 금지.
전체 48개 이하 노드, 루트 포함 최대 7단계. 섹션마다 용도를 드러내는 이름, 여백과 글자 위계, 상황에 맞는 실제 카피와 조작 요소를 설계한다. 좁은 화면은 세로, 데스크톱은 적절히 행과 열을 섞는다. 레이어에 비밀·내부 지시문이나 코드를 포함하지 않는다. 수정 시 기존 트리의 요청 외 요소를 보존한 전체 결과를 출력한다."""


def require(condition):
    if not condition:
        raise ValueError("invalid design")


def _label(value, limit):
    require(isinstance(value, str) and 0 < len(value) <= limit and value.strip())
    require(not re.search(r"[\x00-\x09\x0b-\x1f\ud800-\udfff]", value))
    return value


def _color(value):
    require(isinstance(value, str) and re.fullmatch("#[a-fA-F0-9]{6}", value))
    return value.upper()


def _number(value, low=0, high=96):
    require(type(value) is int and low <= value <= high)
    return value


def _luma(hexcode):
    total = 0
    for i, k in zip((1, 3, 5), (0.2126, 0.7152, 0.0722)):
        x = int(hexcode[i : i + 2], 16) / 255
        total += k * (x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4)
    return total


def _text(item, bg, width):
    require(not set(item) - {"text", "color", "size", "bold", "align"})
    bold = item.get("bold", False)
    align = item.get("align", "left")
    require(type(bold) is bool and align in ("left", "center", "right"))
    size = _number(item.get("size", 16), 12, 72)
    require(width >= size)
    color = _color(item.get("color", "#172723"))
    dark, light = sorted((_luma(bg), _luma(color)))
    require((light + 0.05) / (dark + 0.05) >= 4.5)
    return dict(text=_label(item["text"], 500), color=color, bold=bold, size=size, align=align)


def validate(tree):
    """Normalize optional fields, and reject malformed or unaffordable layouts."""
    require(isinstance(tree, dict) and "children" in tree)
    width = _number(tree.get("width"), 320, 1920)
    count = 0

    def visit(node, depth, available, bg):
        nonlocal count
        count += 1
        require(count <= 48 and depth <= 7 and isinstance(node, dict))
        if "text" in node:
            return _text(node, bg, available)
        fields = {"name", "children", "dir", "gap", "pad", "bg", "radius"}
        require(set(node) <= (fields | {"width"} if depth == 1 else fields))
        children = node.get("children")
        require(isinstance(children, list) and 1 <= len(children) <= 20)
        direction = node.get("dir", "column")
        require(direction in ("row", "column"))
        pad = _number(node.get("pad", 0))
        gap = _number(node.get("gap", 12))
        cols = len(children) if direction == "row" else 1
        inner = (available - 2 * pad - (cols - 1) * gap) / cols
        fill = _color(node["bg"]) if "bg" in node else None
        frame = dict(
            name=_label(node.get("name"), 64),
            dir=direction,
            pad=pad,
            gap=gap,
            radius=_number(node.get("radius", 0)),
            children=[visit(child, depth + 1, inner, fill or bg) for child in children],
        )
        if fill or depth == 1:
            frame["bg"] = fill or bg
        return frame

    return dict(visit(tree, 1, width, "#FFFFFF"), width=width)
