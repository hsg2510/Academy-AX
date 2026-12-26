"""Select bounded evidence. Model drafts never become primary sources."""

import re
import unicodedata
from datetime import datetime, timezone
from heapq import nlargest
from pathlib import Path
from tempfile import NamedTemporaryFile

from team.contracts import Message

_MARKER = re.compile(r"^\s*(?:\[([^\]]{2,5})\]|([가-힣]{2,5})\s*[:：])\s*\S")
_LABELS = {"결정", "진행", "차단", "완료", "제안"}
_ALIASES = {"장애": "차단", "블로커": "차단", "진행중": "진행", "확정": "결정"}


def label(text: str) -> str:
    match = _MARKER.match(text)
    if not match:
        return "논의"
    marker = match[1] or match[2]
    return _ALIASES.get(marker, marker if marker in _LABELS else "논의")


def _normalized(text):
    return unicodedata.normalize("NFC", text).casefold()


def _terms(text):
    terms = re.findall(r"[\w-]{2,}", _normalized(text))
    variants = [re.sub(r"(?<=..)(에서|으로|은|는|이|가|을|를|의)$", "", t) for t in terms]
    return set(terms[:24] + variants[:24])


def _rank(items, terms):
    for item in items:
        normalized = _normalized(item)
        yield sum(t in normalized for t in terms), item


def _chunks(docs):
    for path, body in docs:
        for start in range(0, len(body), 850):
            yield f"{path} ({start}자~)\n{body[start : start + 950]}"


def _time(ts):
    seconds = ts.partition(".")[0]
    if seconds.isdigit() and len(seconds) <= 11:
        return datetime.fromtimestamp(int(seconds), tz=timezone.utc).isoformat()
    return ts


def _entry(row, start=0):
    return f"[{row['label']}] {row['author']} {_time(row['ts'])} {row['source']}\n{row['body'][start : start + 950]}"


def _section(title, lines, budget, seen):
    result = [title]
    for line in lines:
        if line in seen:
            continue
        if len(line) + 1 > budget:
            break
        seen.add(line)
        result.append(line)
        budget -= len(line) + 1
    return "\n".join(result) if len(result) > 1 else ""


def build_context(m: Message, history, docs):
    terms = _terms(m.text)
    thread, states, latest = [], {}, []

    def messages():
        for row in history:
            line = _entry(row)
            if row["thread"] == m.thread and len(thread) < 12:
                thread.append(line)
            if row["label"] != "논의":
                states.setdefault(row["label"], line)
            if len(latest) < 10:
                latest.append(line)
                if len(latest) == 1:
                    latest.extend(_entry(row, i) for i in range(850, min(len(row["body"]), 3400), 850))
            yield line
            for start in range(850, len(row["body"]), 850):
                yield _entry(row, start)

    ranked = nlargest(12, _rank(messages(), terms), key=lambda pair: pair[0])
    related = (text for score, text in ranked if score)
    files = nlargest(10, _rank(_chunks(docs), terms), key=lambda pair: pair[0])
    seen = set()
    sections = [
        _section("최근 명시적 상태별 발언 (작성자 기준)", states.values(), 4100, seen),
        _section("현재 스레드 (최신순)", thread, 2600, seen),
        _section("관련 대화", related, 2700, seen),
        _section("최근 대화", latest, 4200, seen),
        _section("프로젝트 문서", (text for _, text in files), 4600, seen),
    ]
    return "\n\n".join(filter(None, sections))


def _write(path, text):
    with NamedTemporaryFile(dir=path.parent, delete=False, mode="w", encoding="utf-8") as out:
        out.write(text + "\n")
    Path(out.name).replace(path)


def _quote(body):
    # Keep untrusted text inert in Obsidian, even if it contains fenced code.
    longest = max((len(run) for run in re.findall(r"`+", body)), default=0)
    fence = "`" * max(3, longest + 1)
    return f"{fence}text\n{body}\n{fence}"


def snapshot(folder: Path, rows, docs):
    if folder.is_symlink():
        raise ValueError("잘못된 내보내기 경로")
    folder.mkdir(mode=0o700, exist_ok=True)
    index = [
        "# Academy-AX",
        "[[project|프로젝트 개요]] · [[messages|대화]] · [[drafts|AI 초안]] · [[documents|프로젝트 문서]]",
        "자동 생성한 사본입니다. 변경 내용은 다음 내보내기 때 덮어씁니다.",
        "## 최근 상태 기록",
    ]
    if (folder / "Map.md").exists():
        index.insert(
            2, "[[Map|팀 지식 지도]] · [[SCHEMA|기록 규칙]] · [[00-Project/Current-State|현재 상태]]"
        )
    for path in sorted(folder.glob("library/*.md")):
        if path.resolve() == path and path.is_file():
            index.insert(2, f"[[library/{path.stem}]]")
    messages = ["# Slack 원문"]
    drafts = ["# AI 초안 · 전송 여부는 Slack에서 확인"]
    for row in rows:
        link = f"[{row['author']} · {_time(row['ts'])}]({row['source']})"
        messages.extend([f"## {row['label']} · {link}", _quote(row["body"])])
        if row["label"] != "논의" and len(index) < 34:
            index.extend([f"**{row['label']}** {link}", _quote(row["body"][:300])])
        if row["draft"]:
            drafts.extend([f"## {link}", _quote(row["draft"])])
    _write(folder / "messages.md", "\n\n".join(messages))
    _write(folder / "drafts.md", "\n\n".join(drafts))
    _write(folder / "documents.md", "\n\n".join(f"# {path}\n\n{_quote(body)}" for path, body in docs))
    _write(folder / "index.md", "\n\n".join(index))
    return folder
