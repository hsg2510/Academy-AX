"""Human notes stay editable. Only projections and raw mirrors belong to the sync job."""

import hashlib
import json
import re
from pathlib import Path
from tempfile import NamedTemporaryFile

from .inputs import imported, source
from .journal.evidence import _quote
from .worker import ROLES

FOLDERS = {
    "00-Project": "Vision Goals Roadmap",
    "01-Product": "Requirements Features Customer-Personas Business-Model",
    "02-Design": "Design-System User-Flows UX-Research",
    "03-Engineering": "Architecture Domain API Technical-Decisions",
    "04-Research": "Competitors Market Open-Source Technology",
    "05-Decisions": "Accepted Proposed Superseded",
    "06-Execution": "Tasks Milestones Blockers Progress",
    "07-Knowledge": "Concepts Entities Relationships",
    "08-Agent-Memory": "Secretary Product UX Engineering Research",
    "raw": "slack document github figma research artifact draft",
}
AGENTS = {r: ("UX" if r == "ux" else r.title()) for r in ROLES}
LABELS = {v[0]: k for k, v in ROLES.items()}
SCHEMA = """# 팀 위키 사용법

[[index|지식 지도]] · [[project|프로젝트 요약]] · [[00-Project/Current-State|현재 상태]]

원문은 raw에, 근거가 연결된 AI 요약은 주제별 Note 문서에 남습니다. 공동 출처는 같은 자료에 등장했다는 뜻입니다. 봇의 과거 답변은 검토안이며 발송 성공이나 사실을 보증하지 않습니다.

- 사람이 작성한 Slack 발언을 기준으로 상태를 지정합니다. 예시는 `[제안] MVP | 후보 조사`, `[결정] MVP | 진단표부터`입니다. 같은 키로 다시 결정하면 이전 결정은 대체됩니다.
- 업무 표시는 `[할일]`, `[진행]`, `[차단]`, `[완료]`, `[일정]`과 같은 키를 사용합니다. 시각은 Slack 기준입니다.
- 00~04의 주제 폴더에서 직접 만든 문서, project.md와 library/*.md는 팀 공개 자료로 검색·요약됩니다. 자동 생성한 Note- 문서 대신 별도 이름으로 작성하세요.
- raw, History, log, index, Map, Current-State, Event- 및 자동 개념 문서는 생성 결과입니다. 앱 설정과 토큰은 보관함에 적지 마세요.
- 위키는 채널의 메시지 수신 시점 사본을 보존합니다. Slack에서 편집·삭제한 내용은 이전 사본과 로컬 Git에 남을 수 있습니다.
"""


def write(path, body):
    if path.resolve() != path:
        raise ValueError("unsafe vault path")
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_file() and path.read_text() == body:
        return
    with NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as out:
        out.write(body)
    Path(out.name).replace(path)


def initialize(vault):
    if vault.resolve() != vault or any(p.is_symlink() for p in vault.rglob("*")):
        raise ValueError("vault contains symlink")
    if not (vault / "project.md").exists():
        write(vault / "project.md", "# 프로젝트 개요\n")
    for folder, names in FOLDERS.items():
        for name in names.split():
            path = vault / folder / name
            if folder == "00-Project":
                path = path.with_suffix(".md")
                if not path.exists():
                    write(
                        path,
                        f"# {name}\n\n[[project|프로젝트 개요]] · [[00-Project/Current-State|현재 상태]]\n",
                    )
            else:
                path.mkdir(exist_ok=True, parents=True)
    if not (vault / "SCHEMA.md").exists():
        write(vault / "SCHEMA.md", SCHEMA)


def responses(draft):
    for section in re.split(r"\n\n(?=\[[^\n]+ · 검토안\])", draft):
        match = re.match(r"^\[([^\]]+) · 검토안\]", section)
        if match and match[1] in LABELS:
            yield LABELS[match[1]], section


def manual(vault):
    for pattern, kind in [
        ("project.md", "document"),
        ("research-*.md", "research"),
        ("brief-*.md", "research"),
        ("0[0-4]-*/**/*.md", "document"),
        ("artifacts/**/*.md", "artifact"),
        ("artifacts/**/*.txt", "artifact"),
    ]:
        for p in sorted(vault.glob(pattern)):
            if (
                not p.is_file()
                or p.resolve() != p
                or p.stat().st_nlink != 1
                or p.name.startswith(("Note-", "Current-State.", "Map."))
            ):
                continue
            text = p.read_text()
            if (
                text.strip()
                and text
                != f"# {p.stem}\n\n[[project|프로젝트 개요]] · [[00-Project/Current-State|현재 상태]]\n"
            ):
                yield source(kind, p.stem, text, p.relative_to(vault).as_posix())


def collect(journal):
    rows, docs = journal.materials()
    vault = journal.folder / "Brain"
    yield from manual(vault)
    for path, text in sorted(docs, key=lambda item: not item[0].startswith("library/")):
        if text.strip():
            yield source("document", Path(path).stem, text, path)
    yield from imported(journal.folder / "cache")
    for ts, thread, author, body, origin, draft in rows:
        yield source("slack", "Slack " + ts, body, origin, ts=ts, thread=thread, author=author)
        for role, text in responses(draft):
            yield source("draft", role + " " + ts, text, origin, ts=ts, thread=thread, role=role)


def mirror_body(s):
    digest = hashlib.sha256(s.text.encode()).hexdigest()
    meta = json.dumps(
        dict(title=s.title, author=s.author, ts=s.ts, origin=s.origin, thread=s.thread, sha256=digest),
        ensure_ascii=False,
        indent=2,
    )
    link = s.origin if s.kind == "slack" else ""
    return f"# {s.kind} · {s.key}\n\n{link}\n\n{_quote(meta)}\n\n{_quote(s.text)}\n"


def mirror(vault, sources):
    lookup = {s.origin: s for s in sources if s.kind == "slack"}
    for s in sources:
        path = vault / "raw" / s.kind / (s.key + ".md")
        write(path, mirror_body(s))
    for role, name in AGENTS.items():
        lines = [f"# {name} 업무 기록", "AI 초안 · 전송 및 사실 확인 전"]
        for s in sources:
            if s.role == role and s.kind == "draft":
                msg = lookup[s.origin]
                lines += [
                    f"[[raw/slack/{msg.key}|질문]] · [[raw/draft/{s.key}|{s.ts} 답변]]",
                    _quote(s.text),
                ]
        write(vault / "08-Agent-Memory" / name / "History.md", "\n\n".join(lines) + "\n")


def map_notes(vault):
    entries = [
        "# 팀 지식 지도",
        "[[Briefing|팀 브리핑]] · [[index|최근 활동]] · [[SCHEMA|작성 규칙]] · [[project|프로젝트 개요]] · [[log|이력]]",
    ]
    for area in FOLDERS:
        if area == "raw":
            continue
        entries.append("## " + area)
        for path in sorted((vault / area).rglob("*.md")):
            name = path.relative_to(vault).with_suffix("").as_posix()
            content = path.read_text()
            heading = content.split("\n", 1)[0].strip("# ")[:90] or path.stem
            if path.name.startswith("Note-") and len(content.split("\n\n")) >= 3:
                heading = content.split("\n\n")[2][:90]
            label = re.sub(r"[\[\]|<>]", "", heading)
            if not re.search(r"[\[\]|#]", name):
                entries.append(f"- [[{name}|{label}]]")
    write(vault / "Map.md", "\n".join(entries) + "\n")


def lint(vault):
    import unicodedata

    def norm(text):
        return unicodedata.normalize("NFC", text)

    paths = {
        norm(p.relative_to(vault).with_suffix("").as_posix()): p
        for p in vault.rglob("*.md")
        if p.resolve() == p
    }
    broken = []
    for name, p in paths.items():
        if name.startswith("raw/") or name in ("messages", "documents", "drafts"):
            continue
        text = norm(p.read_text())
        for ref in re.findall(r"(?<!!)\[\[([^#|\]\n]+)", text):
            if ref not in paths:
                broken.append([name, ref])
    return broken
