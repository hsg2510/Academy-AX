"""Run project checks and publish only the worktree they verified."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys


def git(*args):
    return subprocess.check_output(["git", *args])


def content(path):
    try:
        mode = path.lstat().st_mode
    except FileNotFoundError:
        return b"deleted"
    if stat.S_ISLNK(mode):
        return b"link:" + os.fsencode(os.readlink(path))
    if not stat.S_ISREG(mode):
        raise ValueError(f"검사할 수 없는 경로 {path}")
    return str(mode).encode() + b":" + hashlib.sha256(path.read_bytes()).digest()


def fingerprint():
    digest = hashlib.sha256(git("rev-parse", "--verify", "HEAD"))
    files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    for raw in sorted(set(files.split(b"\0"))):
        if raw in (b"", b"docs/code-map.html"):
            continue
        digest.update(raw + b"\0")
        digest.update(hashlib.sha256(content(Path(os.fsdecode(raw)))).digest())
    return digest.hexdigest()


def check_qa():
    report = subprocess.check_output(["pnpm", "--silent", "ade", "qa", "check"], text=True)
    print(report, flush=True)
    state = json.loads(report)
    if not isinstance(state, dict) or state.get("ready") is not True or state.get("blockers"):
        raise ValueError("ADE QA가 완료되지 않았습니다.")


def finish():
    gate = fingerprint()
    for stage in ("check", "test", "e2e"):
        subprocess.run(["pnpm", stage], check=True)
    check_qa()
    if fingerprint() != gate:
        raise ValueError("검사 중 입력이 변경되었습니다. python3 -B scripts/code-map/finish.py를 다시 실행하세요.")
    print("ADE 검증 완료 · 코드 지도를 갱신합니다.", flush=True)
    subprocess.run([sys.executable, "-B", "scripts/code-map/sync.py"], check=True,
                   env={**os.environ, "AX_MAP_GATE": gate})


if __name__ == "__main__":
    try:
        finish()
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        if isinstance(error, subprocess.CalledProcessError) and error.stdout:
            print(error.stdout, file=sys.stderr)
        raise SystemExit(f"ADE 완료 단계 중단 · {error}") from None
