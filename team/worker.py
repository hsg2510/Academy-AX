"""Shared role labels, team guidance and journal formatting."""

import re
from pathlib import Path

TEMPLATES = Path(__file__).parent / "roles"
POLICY = (TEMPLATES / "policy.md").read_text().strip()
ROLES = {}
for _role in ("secretary", "product", "ux", "engineering", "research"):
    _title, _duty = (TEMPLATES / (_role + ".md")).read_text().strip().split("\n\n", 1)
    ROLES[_role] = (_title.removeprefix("# Academy-AX "), _duty)


HOLD_NOTICE = "답변 보류 · 담당 모델 응답을 확인할 수 없습니다."
_BOUNDARY = re.compile(r"\n\n(?=\[[^\n]+ · 검토안\])")
_LABELS = {v[0]: k for k, v in ROLES.items()}


def responses(draft):
    for part in _BOUNDARY.split(draft):
        match = re.match(r"^\[([^\]]+) · 검토안\]", part)
        if match and match[1] in _LABELS:
            yield _LABELS[match[1]], part


def usable_draft(draft, source):
    """Omit only the exact system receipts stored by earlier listeners."""
    if HOLD_NOTICE not in draft:
        return draft
    notices = {section(role, HOLD_NOTICE, source) for role in ROLES}
    return "\n\n".join(part for part in _BOUNDARY.split(draft) if part not in notices)


def without_heading(role, body):
    """Only discard repeated labels belonging to this speaker, at the start of a message."""
    name = re.escape(ROLES[role][0])
    prefix = rf"(?:>\s*)?(?:\*\*)?\[{name}\s*·\s*[^\[\]\n]{{1,60}}\](?!\()(?:\*\*)?\s*"
    return re.sub(rf"^(?:{prefix})+", "", body.strip()) or body.strip()


def excerpt(text, limit=1200):
    """End previews between sentences, never inside a link, code block or emphasis."""
    if len(text) <= limit:
        return text
    suffix = "긴 내용 일부를 생략했습니다."
    end = 0
    for match in re.finditer(
        r"""[.!?。！？][”’"')\]]*(?=\s)|\n\s*\n""", text[:limit], re.MULTILINE
    ):
        if match.end() > limit - len(suffix) - 2:
            break
        candidate = text[: match.end()]
        if (
            candidate.count("`") % 2
            or candidate.count("**") % 2
            or candidate.count("[") != candidate.count("]")
            or candidate.count("(") != candidate.count(")")
        ):
            continue
        end = match.end()
    return (text[:end].strip() + "\n\n" + suffix).strip()


def section(role, body, source):
    body = without_heading(role, body)
    # Only this wrapper may introduce new role headers to the channel journal.
    quoted = re.sub(r"(?m)^\[([^\]\n]+ · 검토안)\]", r"> [\1]", body)
    return f"[{ROLES[role][0]} · 검토안] {quoted}\n{source}"


def eligible(m, since) -> bool:
    return since is not None and float(m.ts) >= since
