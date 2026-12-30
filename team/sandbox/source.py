"""Copy only team source text. This module is also streamed into the isolated Python interpreter."""

import difflib
import os
import re
import stat
from pathlib import Path

ROOTS = ("src", "app", "tests", "packages")
SKIP = {"node_modules", "dist", "build", "coverage", "vendor", "__pycache__", "venv"}
EXT = {".py", ".js", ".ts", ".tsx", ".jsx", ".mjs", ".css", ".scss", ".vue", ".html"}
MODULES = {
    "team",
    "team/attention",
    "team/collab",
    "team/kanban",
    "team/turns",
    "team/deliverables",
    "team/design",
    "team/design/flow",
    "team/design/render",
    "team/ingest",
    "team/inquiry",
    "team/journal",
    "team/retrieval",
    "team/sandbox",
    "team/slack",
    "team/wiki",
}
SUPPORT = {
    "package.json",
    "pnpm-lock.yaml",
    "eslint.config.mjs",
    "tsconfig.json",
    "vitest.config.ts",
    "playwright.config.ts",
    "scripts/eslint/max-lines-per-class.mjs",
    ".gitignore",
    ".prettierignore",
    ".prettierrc",
    "AGENTS.md",
    "scripts/team",
    "docs/project-map.html",
    "team/roles/secretary.md",
    "team/slack/apps/secretary.json",
}
SUPPORT_DIRS = {
    "docs",
    "docs/specs",
    "scripts",
    "scripts/eslint",
    "scripts/code-map",
    "team/roles",
    "team/design/assets",
    "team/slack/apps",
    "team/skills",
}
MATERIAL = re.compile(
    r"docs/specs/[\w-]+\.md|team/roles/(?:(?:engineering|product|ux|research|policy)\.md|config\.yaml)"
    r"|team/skills/[\w-]+/SKILL\.md"
    r"|team/design/assets/(?:draw|inspect|library)\.txt"
    r"|team/design/render/(?:build|fake|fonts|snapshot|write)\.txt"
    r"|team/slack/apps/(?:product|ux|research|engineering)\.json"
)
FILE = 128 * 1024
TOTAL = 50 * 1024 * 1024
PRIVATE = re.compile(
    r"credential|secret|passwd|password|private|token|api[-_]?key|\.env", re.IGNORECASE
)
KEY = re.compile(
    r"-----[B]EGIN [^\n]{0,80}PRIVATE KEY|(?:xox[baprs]|xapp)-[\w-]{10,}"
    r"|(?:sk-|gh[opusr]_|github_pat_)[\w-]{16,}"
    r"""|(?:api[-_]?key|password|secret|token)["']?\s*[:=]\s*["']?[^\s"']+""",
    re.IGNORECASE,
)


def part(name):
    return (
        name.lower() not in SKIP
        and re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,90}", name)
        and not PRIVATE.search(name)
    )


def allowed(name, engineering=False):
    if not isinstance(name, str) or len(name) > 240:
        return False
    parts = name.split("/")
    if not all(map(part, parts)):
        return False
    path = Path(name)
    if engineering and path.parent.as_posix() in MODULES:
        return path.suffix in {".py", ".mjs", ".swift"}
    return parts[0] in ROOTS and path.suffix in EXT


def _secret(text, name):
    if name.startswith("team/") and name.endswith(".py"):
        # The Slack adapter passes references, not literal credentials.
        text = re.sub(
            r"(?m)(?:token)(?:: str(?=[,)]|$)|=(?:app_|bot_)?token(?=[,)])| = _\w+\.set\()"
            r'|(?:Token|token)": token(?=[,}])|(?:if |not )(?:token):$',
            "",
            text,
        )
        if Path(name).name.startswith("test_"):
            text = re.sub(
                r"""(?:SLACK_TOKEN|\?token)="?private"|API_(?:KEY)\s*=\s*'(?:sample-value|demo)'""",
                "",
                text,
            )
    return KEY.search(text)


def clean(text, name=""):
    return (
        isinstance(text, str)
        and len(text.encode()) <= FILE
        and not _secret(text, name)
        and not re.search(
            r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]|\r(?!\n)",
            text,
        )
    )


def read_file(directory, name, *, launcher=False):
    with open(
        name,
        "rb",
        opener=lambda path, flags: os.open(
            path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory
        ),
    ) as stream:
        st = os.fstat(stream.fileno())
        if (
            not stat.S_ISREG(st.st_mode)
            or (st.st_mode & 0o111 and not launcher)
            or st.st_nlink != 1
        ):
            return None
        return stream.read(FILE + 1).decode()


def _directory(path, engineering, support):
    if not part(path.name) or len(str(path)) > 240:
        return False
    if path.parts[0] in ROOTS:
        return True
    if engineering and str(path) in MODULES:
        return True
    return support and (str(path) in SUPPORT_DIRS or str(path.parent) == "team/skills")


def _walk(repo, engineering, support_files):
    def fail(error):
        raise error

    for base, dirs, files, directory in os.fwalk(repo, follow_symlinks=False, onerror=fail):
        prefix = Path(base).relative_to(repo)
        dirs[:] = [d for d in dirs if _directory(prefix / d, engineering, bool(support_files))]
        for filename in files:
            name = (prefix / filename).as_posix()
            if allowed(name, engineering) or (
                support_files
                and (name in support_files or (MATERIAL.fullmatch(name) and not PRIVATE.search(name)))
            ):
                yield name, directory, filename


def snapshot(repo, strict=False, *, engineering=False, support=False):
    data = {}
    size = 0
    if strict:
        for root in ROOTS + (("team",) if engineering else ()):
            folder = repo / root
            if folder.is_symlink() or (folder.exists() and not folder.is_dir()):
                raise ValueError("unsafe root")
    support_files = SUPPORT if support else set()
    if engineering and support:
        # Load the verifier and its input list together, even in a long-lived listener.
        from . import code_map

        support_files = SUPPORT | code_map.INPUTS
    for name, directory, filename in _walk(repo, engineering, support_files):
        try:
            text = read_file(directory, filename, launcher=name == "scripts/team")
        except (OSError, UnicodeError):
            text = None
        if not clean(text, name):
            if strict:
                raise ValueError("unsafe source")
            continue
        data[name] = text
        size += len(text.encode())
        if size > TOTAL or len(data) > 300:
            raise ValueError("source limit")
    if engineering and support:
        code_map.attach(repo, data)
        if code_map.MAP in data and not code_map.INPUTS.issubset(data):
            raise ValueError("incomplete code map inputs")
        if sum(len(text.encode()) for text in data.values()) > TOTAL or len(data) > 300:
            raise ValueError("source limit")
    return data


def validate(files, engineering=False):
    if not isinstance(files, dict) or len(files) > 300:
        raise ValueError("invalid snapshot")
    total = 0
    for path, text in files.items():
        if not allowed(path, engineering) or not clean(text, path):
            raise ValueError("invalid source")
        total += len(text.encode())
        if total > TOTAL:
            raise ValueError("source limit")


def changes(before, after, *, engineering=False):
    validate(before, engineering)
    validate(after, engineering)
    output = []
    lines = 0
    for path in sorted(before.keys() | after.keys()):
        if before.get(path) == after.get(path):
            continue
        old = "a/" + path
        new = "b/" + path
        output.append(f"diff --git {old} {new}\n")
        if path not in before:
            output.append("new file mode 100644\n")
            old = "/dev/null"
        if path not in after:
            output.append("deleted file mode 100644\n")
            new = "/dev/null"
        left = before.get(path, "").splitlines(True)
        right = after.get(path, "").splitlines(True)
        lines += len(left) + len(right)
        if lines > 8000:
            raise ValueError("diff too large")
        for line in difflib.unified_diff(left, right, old, new):
            output.append(
                line if line.endswith("\n") else line + "\n\\ No newline at end of file\n"
            )
    result = "".join(output)
    if len(result.encode()) > FILE:
        raise ValueError("patch limit")
    return result
