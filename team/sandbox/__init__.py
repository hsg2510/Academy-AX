"""Single-job Docker Desktop executor. Never evaluate model output on macOS."""

import inspect
import json
import os
import re
import selectors
import subprocess
import tempfile
import time
import uuid
from pathlib import Path

from . import source

IMAGE = Path.home() / ".local/share/academy-ax/sandbox.image"
SOCKET = "unix://" + str(Path.home() / ".docker/run/docker.sock")
TIMEOUT = 20
WORKSPACE_SECONDS = 60 * 60
OWNER = "10001:10001"
WORK = "/work/repo"
SEED = """
import json,sys,os
from pathlib import Path
os.umask(0o022)
repo=Path("/work/repo")
repo.mkdir()
for name,text in json.load(sys.stdin).items():
    path=repo/name
    path.parent.mkdir(parents=True,exist_ok=True)
    path.write_text(text)
    if path.suffix in {".json", ".md", ".yaml", ".txt"}:
        path.chmod(0o444)
deps=Path("/opt/ax")
if (repo/"package.json").exists() and deps.exists():
    for filename in ("package.json", "pnpm-lock.yaml"):
        if (repo/filename).read_bytes() != (deps/filename).read_bytes():
            raise RuntimeError("rebuild the project image")
    modules=repo/"node_modules"
    modules.mkdir()
    for dep in (deps/"node_modules").iterdir():
        (modules/dep.name).symlink_to(dep)
    # Only the image's pinned launcher is available. Keep the runtime read-only and reports temporary.
    ade=repo/".ade"
    ade.mkdir(exist_ok=True)
    for filename in ("ade.mjs", "ade.lock.json", "config.json"):
        (ade/filename).write_bytes((deps/".ade"/filename).read_bytes())
        (ade/filename).chmod(0o444)
    home=Path("/tmp/.ade")
    home.mkdir(exist_ok=True)
    (home/"runtime").symlink_to("/opt/ade/runtime")
"""
REPORT = (
    inspect.getsource(source)
    + "\nimport json\nprint(json.dumps(snapshot(Path.cwd(),True,engineering=True),ensure_ascii=False))"
)


def options(name, role, image):
    user = OWNER if role == "engineering" else "10002:10002"
    return [
        "run",
        "--detach",
        "--rm",
        "--name",
        name,
        "--pull=never",
        "--network=none",
        "--read-only",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges",
        "--pids-limit=64",
        "--cpus=1",
        "--memory=384m",
        "--memory-swap=384m",
        "--ulimit=nofile=256:256",
        "--log-driver=none",
        "--user=" + user,
        "--tmpfs=/work:rw,noexec,nosuid,nodev,size=32m,uid=10001,gid=10001,mode=0755",
        "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=32m,mode=1777",
        "--env=HOME=/tmp",
        "--env=PYTHONDONTWRITEBYTECODE=1",
        "--env=NODE_OPTIONS=--max-old-space-size=160",
        image,
        "sleep",
        str(WORKSPACE_SECONDS),
    ]


def capture(process, limit, timeout):
    deadline = time.monotonic() + timeout
    output = bytearray()
    with selectors.DefaultSelector() as selector:
        selector.register(process.stdout, selectors.EVENT_READ)
        while selector.select(deadline - time.monotonic()):
            chunk = os.read(process.stdout.fileno(), 32768)
            if not chunk:
                code = process.wait(timeout=max(0.01, deadline - time.monotonic()))
                return code, output.decode(errors="replace")
            output.extend(chunk)
            if len(output) > limit:
                raise RuntimeError("sandbox output limit")
            if time.monotonic() > deadline:
                break
        raise RuntimeError("sandbox timeout")


def _docker(args, *, payload=b"", limit=24576, timeout=20, check=True):
    cmd = ["/usr/local/bin/docker", "--host", SOCKET, *args]
    try:
        with tempfile.TemporaryDirectory() as home, tempfile.TemporaryFile() as stream:
            stream.write(payload)
            stream.seek(0)
            with subprocess.Popen(
                cmd,
                cwd=home,
                env={"HOME": home, "PATH": "/usr/bin:/bin"},
                stdin=stream,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
            ) as process:
                try:
                    code, out = capture(process, limit, timeout)
                finally:
                    if process.poll() is None:
                        process.kill()
    except (OSError, subprocess.TimeoutExpired) as error:
        raise RuntimeError("sandbox CLI unavailable") from error
    if check and code:
        raise RuntimeError("sandbox operation failed")
    return code, out


class Sandbox:
    def __init__(self, role, repo):
        if role not in ("product", "research", "secretary", "ux", "engineering"):
            raise ValueError("unknown role")
        self.role = role
        self.repo = Path(repo).resolve(strict=True)
        self.name = None

    def __enter__(self):
        if self.name:
            raise RuntimeError("sandbox active")
        try:
            image = IMAGE.read_text().strip()
            engineering = self.role == "engineering"
            files = source.snapshot(self.repo, engineering=engineering, support=engineering)
            self.before = {k: v for k, v in files.items() if source.allowed(k, engineering)}
        except OSError as error:
            raise RuntimeError("sandbox setup required") from error
        if not re.fullmatch("sha256:[a-f0-9]{64}", image):
            raise RuntimeError("sandbox image missing")
        self.name = "ax-" + uuid.uuid4().hex
        try:
            _docker(options(self.name, self.role, image))
            _docker(
                ["exec", "-i", "--user", OWNER, self.name, "python", "-I", "-B", "-c", SEED],
                payload=json.dumps(files, ensure_ascii=False).encode(),
            )
        except BaseException:
            self.close()
            raise
        return self

    def _exec(self, args, **kwargs):
        if not self.name:
            raise RuntimeError("sandbox inactive")
        try:
            return _docker(["exec", "--workdir", WORK, self.name, *args], **kwargs)
        except BaseException:
            self.close()
            raise

    def run(self, command):
        if (
            not isinstance(command, str)
            or not command.strip()
            or len(command.encode()) > 16000
            or "\0" in command
        ):
            raise ValueError("invalid command")
        code, text = self._exec(["/bin/sh", "-c", command], timeout=TIMEOUT, check=False)
        return f"exit={code}\n{text}"

    def patch(self):
        if self.role != "engineering":
            return ""
        _, text = self._exec(["python", "-I", "-B", "-c", REPORT], limit=2 * source.TOTAL + 131072)
        return source.changes(self.before, json.loads(text), engineering=True)

    def close(self):
        if self.name:
            name, self.name = self.name, None
            _docker(["rm", "--force", name], timeout=8, check=False)

    def __exit__(self, *args):
        self.close()
