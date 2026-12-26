"""Only a direct human request can grant a design job. Never interpret URLs as instructions."""

import re

from ..scope import offline
from ..settings import CHANNEL, TEAM

_MENTION = re.compile(r"^<@([A-Z0-9]+)>\s*(.+)$", re.S)
_LABEL = re.compile(r"^\[(?:피그마|figma)\s*(생성|수정|프로토타입|디자인 시스템)\]\s*(.+)$", re.I | re.S)
_DIRECTION = re.compile(
    r"(?:피그마|\bfigma)\s*(?:프로토타입|디자인\s*시스템|에서|에|로|(?:를\s*)?(?:사용|활용|이용)해|(?:를\s*)?통해)",
    re.I,
)
_ACTION = re.compile(
    r"(만들어|그려|생성해|작성해|디자인해|설계해|구현해|제작해|제시해|수정해|바꿔|변경해|추가해|고쳐|개선해|업데이트해)\s*(?:줘|주세요|주라|부탁해|주실래요|주시면|주십시오)?[.!。\s]*$"
)
_EDIT = re.compile("수정해|바꿔|변경해|추가해|고쳐|개선해|업데이트해")


def _operation(raw):
    if re.search(r"figma\.com/|(?:^|\n)\s*(?:>|&gt;)", raw, re.I):
        return None
    text = re.sub(
        r'<[^>]*>|https?://\S+|\x60[^\x60]*\x60|“[^”]*”|"[^"]*"|‘[^’]*’|\x27[^\x27]*\x27', " ", raw
    ).strip()
    if (
        not text
        or offline(text)
        or re.search(
            r"하지\s*(마|말|않)|쓰지|금지|예시\s*명령|요청\s*취소|메시지로만|말로만|설명만", text
        )
    ):
        return None
    label = _LABEL.fullmatch(text)
    if label:
        return "edit" if label[1] == "수정" else "create"
    text = re.sub(r"(?:파일|첨부|미리보기|업로드)(?:는|를|을)?\s*(?:없이|제외)", "", text)
    target = _DIRECTION.search(text)
    if not target:
        return None
    rest = text[target.end() :]
    if re.search(
        r"가능한지|방법|어떻게\s*쓰|없이|제외|말고|하지\s*말|(?:줘|주세요)\s*(?:라|했)|번역|이메일을?\s*작성|보고서|요청\s*메일|자료를\s*참고|문서를?\s*분석|프롬프트",
        rest,
    ):
        return None
    action = _ACTION.search(rest)
    if not action:
        return None
    return "edit" if _EDIT.match(action[1]) else "create"


def intent(m, ids):
    if (
        (m.team, m.channel) != (TEAM, CHANNEL)
        or not re.fullmatch("[UW][A-Z0-9]+", m.user)
        or m.user in ids
    ):
        return None
    match = _MENTION.fullmatch(m.text.strip())
    if not match or ids.get(match[1]) != "ux":
        return None
    return _operation(match[2])
