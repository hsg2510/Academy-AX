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


def section(role, body, source):
    # Only this wrapper may introduce new role headers to the channel journal.
    quoted = re.sub(r"(?m)^\[([^\]\n]+ · 검토안)\]", r"> [\1]", body)
    return f"[{ROLES[role][0]} · 검토안] {quoted}\n{source}"


def eligible(m, since) -> bool:
    return since is not None and float(m.ts) >= since
