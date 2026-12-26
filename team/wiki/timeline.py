"""Replay explicit Slack markers in effective time order."""

import re
from datetime import datetime, timezone
from decimal import Decimal

from .notes import digest, plain, raw

MARKER = re.compile(r"^\s*(?:\[([가-힣]+)\]|([가-힣]+)\s*[:：])\s*(.+)", re.S)
ALIASES = {"장애": "차단", "블로커": "차단", "확정": "결정", "진행중": "진행"}
EXECUTION = {
    "진행": "Progress",
    "차단": "Blockers",
    "완료": "Milestones",
    "할일": "Tasks",
    "일정": "Milestones",
}


def stamp(value):
    if not re.fullmatch(r"[0-9]{1,11}(?:\.[0-9]{1,9})?", value):
        raise ValueError("Slack 시각 확인 필요")
    return Decimal(value)


def event(s):
    if s.kind != "slack" or not s.author or not s.ts:
        return None
    m = MARKER.match(s.text)
    if not m:
        return None
    marker = m[1] or m[2]
    label = ALIASES.get(marker, marker)
    if label not in EXECUTION and label not in ("결정", "제안"):
        return None
    stamp(s.ts)
    body = m[3].strip()
    key, sep, detail = body.partition("|")
    if not body or (sep and (not key.strip() or not detail.strip())):
        return None
    # A free-form decision never silently replaces another.
    return dict(
        label=label,
        text=plain(body, 1800),
        author=plain(s.author, 60),
        key=key.strip() if sep else s.key,
        ts=s.ts,
        source=raw(s),
        origin=plain(s.origin),
        uid=s.key,
    )


def describe(item):
    at = datetime.fromtimestamp(int(stamp(item["ts"])), tz=timezone.utc)
    return f"{item['text']} · {item['author']} · {at.isoformat()} · {item['source']} · {item['origin']}"


def active(events, at=""):
    until = stamp(at) if at else None
    return {
        e["key"]: e
        for e in events
        if e["label"] == "결정" and (until is None or stamp(e["ts"]) <= until)
    }


def summary(events, at=""):
    return (
        "\n".join("- " + describe(e) for e in active(events, at).values())
        or "명시적으로 기록한 결정이 없습니다."
    )


def latest_tasks(events, at=""):
    until = stamp(at) if at else None
    return {
        e["key"]: e
        for e in events
        if e["label"] in EXECUTION and (until is None or stamp(e["ts"]) <= until)
    }


def task_summary(events, at):
    latest = sorted(latest_tasks(events, at).values(), key=lambda e: stamp(e["ts"]), reverse=True)
    return "\n".join(f"- {e['label']} · {describe(e)}" for e in latest) or "기록된 업무가 없습니다."


def render(events):
    pages = {}
    visible = set()
    decisions = active(events)
    previous = {}
    supersedes = {}
    tasks = latest_tasks(events)
    for e in events:
        if e["label"] == "결정":
            if e["key"] in previous:
                supersedes[previous[e["key"]]] = e
            previous[e["key"]] = e["uid"]

    def path(item):
        label = item["label"]
        if label in EXECUTION:
            folder = "06-Execution/" + EXECUTION[label]
        else:
            status = (
                "Proposed"
                if label == "제안"
                else ("Superseded" if item["uid"] in supersedes else "Accepted")
            )
            folder = "05-Decisions/" + status
        return folder + "/Event-" + digest(item["uid"])[:14]

    current = ["# 현재 상태", "사람이 명시한 Slack 발언으로 구성합니다.", "## 결정"]
    for e in events:
        target = path(e)
        following = supersedes.get(e["uid"])
        superseded = (
            f"\n\n대체됨 · [[{path(following)}|후속 결정]] · {following['ts']}" if following else ""
        )
        pages[target] = f"# {e['label']} · {e['text'][:60]}\n\n{describe(e)}{superseded}\n"
    for d in decisions.values():
        visible.add(path(d))
        current.append(f"- [[{path(d)}|{d['text'][:100]}]] · {d['source']}")
    if not decisions:
        current.append(summary(events))
    current.append("## 업무")
    board = []
    for item in tasks.values():
        destination = path(item)
        visible.add(destination)
        board.append(f"- {item['label']} · [[{destination}|{item['text'][:100]}]] · {item['source']}")
    if board:
        pages["06-Execution/Tasks/Board"] = "# 업무별 최근 상태\n\n" + "\n".join(board) + "\n"
    current.extend(board or ["기록된 업무가 없습니다."])
    pages["00-Project/Current-State"] = "\n\n".join(current) + "\n"
    visible.add("00-Project/Current-State")
    return pages, visible
