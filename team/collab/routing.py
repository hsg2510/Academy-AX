"""Human controls apply only at Slack ingress, never to generated text."""

import re

from ..worker import ROLES

PREFIX = re.compile(
    r"^(?:<@[A-Z0-9]+>\s*)*\[(요약|실시간|조용히|회의|협업|협업 중단|silent|live|summary|meeting)\]",
    re.IGNORECASE,
)
MODES = {
    "요약": "summary",
    "조용히": "silent",
    "실시간": "live",
    "회의": "meeting",
    "협업": "summary",
}
SPECIALISTS = {
    "product": r"기획|프로덕트|product",
    "ux": r"디자인|디자이너|ux",
    "engineering": r"개발|엔지니어|engineering",
    "research": r"조사|리서치|research",
}


def visibility(text):
    match = PREFIX.match(text.strip())
    if match:
        label = match[1].lower()
        return MODES.get(label, label)
    if re.search(r"(토론|회의)(?:을|를)?\s*(?:해|하자|진행|시작|열어|부탁)", text):
        return "meeting"
    if re.search(r"(?:협업|논의|작업)\s*과정.{0,12}(?:보여|공유)", text):
        return "live"
    return "summary"


def explicit(text):
    return bool(
        PREFIX.match(text.strip())
        or visibility(text) != "summary"
        or re.search(r"(?:협업|협의)(?:을|를)?\s*(해|하자|해서|진행|부탁)", text)
    )


def participants(text, direct):
    named = [
        role for role, pattern in SPECIALISTS.items() if re.search(pattern, text, re.IGNORECASE)
    ]
    if len(direct) >= 2:
        return direct
    selected = list(dict.fromkeys([r for r in direct if r != "secretary"] + named))
    if len(selected) < 2:
        selected = list(dict.fromkeys(selected + ["product", "ux", "engineering"]))
    return selected


def configure(m, choice, ids):
    direct = [role for uid, role in ids.items() if role in ROLES and f"<@{uid}>" in m.text]
    mode = visibility(m.text)
    choice["mode"] = mode
    if mode == "meeting" or (explicit(m.text) and (not direct or direct == ["secretary"])):
        named = any(re.search(pattern, m.text, re.IGNORECASE) for pattern in SPECIALISTS.values())
        choice["roles"] = participants(m.text, direct if named else direct or choice["roles"])
    if explicit(m.text) or len(choice["roles"]) > 1:
        choice["job"] = True
    return choice


def stop(j, m, post):
    j.context_scope(m)
    with j.transaction() as db:
        if not db.execute(
            "UPDATE messages SET state='done' WHERE ts=? AND state='pending'", (m.ts,)
        ).rowcount:
            return
        count = db.execute(
            """UPDATE messages SET state='stopping'
            WHERE author=? AND thread=? AND state='queued' AND (length(ts),ts)<(length(?),?)
            AND ts IN (SELECT ts FROM jobs WHERE kind='agent')
            AND ts NOT IN (SELECT ts FROM runs)""",
            (m.user, m.thread, m.ts, m.ts),
        ).rowcount
    if post:
        body = (
            f"협업 {count}건을 중단합니다. 진행 중인 호출의 결과도 게시하지 않습니다."
            if count
            else "이 스레드에서 중단할 본인 협업 업무가 없습니다."
        )
        post("secretary", m, body)
