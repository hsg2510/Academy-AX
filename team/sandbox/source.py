"""Copy only team source text. This module is also streamed into the isolated Python interpreter."""

import difflib
import os
import re
import stat
from pathlib import Path

ROOTS = ("src", "app", "tests", "packages")
SKIP = {"node_modules", "dist", "build", "coverage", "vendor", "__pycache__", "venv"}
EXT = {".py", ".js", ".ts", ".tsx", ".jsx", ".mjs", ".css", ".scss", ".vue", ".html"}
FILE = 128 * 1024
TOTAL = 2 * 1024 * 1024
PRIVATE = re.compile(r"credential|secret|passwd|password|private|token|api[-_]?key|\.env", re.IGNORECASE)
KEY = re.compile(
    r"""-----BEGIN [^\n]{0,80}PRIVATE KEY|xox[baprs]-[\w-]{10,}|(?:sk-|ghp_|github_pat_)[\w-]{16,}|(?:api[-_]?key|password|secret|token)["']?\s*[:=]\s*["']?[^\s"']+""",
    re.IGNORECASE,
)


def part(name):
    return (
        name.lower() not in SKIP
        and re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,90}", name)
        and not PRIVATE.search(name)
    )


def allowed(name):
    if not isinstance(name, str) or len(name) > 240:
        return False
    parts = name.split("/")
    return parts[0] in ROOTS and Path(name).suffix in EXT and all(map(part, parts))


def clean(text):
    return (
        isinstance(text, str)
        and len(text.encode()) <= FILE
        and not KEY.search(text)
        and not re.search(
            r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]|\r(?!\n)", text
        )
    )


def read_file(directory, name):
    with open(
        name,
        "rb",
        opener=lambda path, flags: os.open(
            path, flags | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory
        ),
    ) as stream:
        st = os.fstat(stream.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_mode & 0o111 or st.st_nlink != 1:
            return None
        return stream.read(FILE + 1).decode()


def snapshot(repo, strict=False):
    def fail(error):
        raise error

    data = {}
    size = 0
    for root in ROOTS:
        folder = repo / root
        if folder.is_symlink() or not folder.is_dir():
            if strict and (folder.is_symlink() or folder.exists()):
                raise ValueError("unsafe root")
            continue
        for base, dirs, files, directory in os.fwalk(folder, follow_symlinks=False, onerror=fail):
            dirs[:] = [d for d in dirs if part(d) and len(str(Path(base, d).relative_to(repo))) < 240]
            for filename in files:
                name = Path(base, filename).relative_to(repo).as_posix()
                if not allowed(name):
                    continue
                try:
                    text = read_file(directory, filename)
                except (OSError, UnicodeError):
                    text = None
                if not clean(text):
                    if strict:
                        raise ValueError("unsafe source")
                    continue
                data[name] = text
                size += len(text.encode())
                if size > TOTAL or len(data) > 300:
                    raise ValueError("source limit")
    return data


def validate(files):
    if not isinstance(files, dict) or len(files) > 300:
        raise ValueError("invalid snapshot")
    total = 0
    for path, text in files.items():
        if not allowed(path) or not clean(text):
            raise ValueError("invalid source")
        total += len(text.encode())
        if total > TOTAL:
            raise ValueError("source limit")


def changes(before, after):
    validate(before)
    validate(after)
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
            output.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
    result = "".join(output)
    if len(result.encode()) > FILE:
        raise ValueError("patch limit")
    return result
