from pathlib import Path

from .vault import write
from .worker import POLICY, ROLES, TEMPLATES


def soul(role):
    label, duty = ROLES[role]
    return f"# Academy-AX {label}\n\n{duty}\n\n{POLICY}\n"


def install_role(root: Path, role: str) -> Path:
    identity = soul(role)
    home = root.resolve() / "roles" / role / ".hermes"
    if root.is_symlink() or home.resolve() != home:
        raise ValueError("unsafe team role path")
    home.mkdir(parents=True, exist_ok=True, mode=0o700)
    write(home / "SOUL.md", identity)
    write(home / "config.yaml", (TEMPLATES / "config.yaml").read_text())
    skill = Path("skills/ax-work/SKILL.md")
    write(home / skill, (TEMPLATES.parent / skill).read_text())
    return home


def initialize(root: Path) -> None:
    for role in ROLES:
        install_role(root, role)
