"""A single scheduler owns the private connection to the team's Hermes Kanban."""

from __future__ import annotations

import json
import socket
import subprocess
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory

from ..session import PYTHON
from ..worker import ROLES


@dataclass(frozen=True)
class Card:
    role: str
    data: dict
    status: str
    result: dict | None


def database_path(folder):
    if folder.resolve() != folder or not folder.is_dir():
        raise ValueError("unsafe Kanban folder")
    path = folder / "collab.sqlite3"
    for suffix in ("", "-wal", "-shm", "-journal", ".init.lock"):
        entry = path.with_name(path.name + suffix)
        if entry.is_symlink() or (
            entry.exists() and (not entry.is_file() or entry.stat().st_nlink != 1)
        ):
            raise ValueError("unsafe Kanban database")
    return path


def _launch(folder, channel, home):
    # claim_task invokes Hermes lifecycle hooks. Never import personal plugins,
    # inherit gateway settings or expose credentials in this interpreter.
    return subprocess.Popen(
        [
            str(PYTHON),
            "-IB",
            str(Path(__file__).with_name("native.py")),
            str(database_path(folder)),
            str(channel.fileno()),
        ],
        env={
            "HOME": home,
            "HERMES_HOME": home + "/.hermes",
            "PATH": "/usr/bin:/bin",
            "LANG": "en_US.UTF-8",
            "HERMES_KANBAN_BUSY_TIMEOUT_MS": "5000",
        },
        cwd=home,
        pass_fds=(channel.fileno(),),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


@contextmanager
def _connection(folder):
    with TemporaryDirectory() as home:
        parent, child = socket.socketpair()
        process = None
        try:
            with parent:
                with child:
                    parent.settimeout(30)
                    process = _launch(folder, child, home)
                with parent.makefile("rb") as reader:
                    yield parent, reader
        finally:
            if process is not None:
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()


class Board:
    """All lifecycle transitions and stored results belong to Hermes."""

    def __init__(self, folder: Path):
        with ExitStack() as stack:
            self._socket, self._reader = stack.enter_context(_connection(folder))
            self._reply()
            self._resources = stack.pop_all()

    def close(self):
        self._resources.close()

    def _reply(self):
        line = self._reader.readline()
        if not line:
            raise ConnectionError("Hermes Kanban disconnected")
        error, value = json.loads(line)
        if error:
            raise RuntimeError("Hermes Kanban " + error)
        return value

    def _call(self, operation, ts, *args):
        # Hermes interprets tenant=None as all requests, including for cancellation.
        if not isinstance(ts, str) or not ts.strip():
            raise ValueError("missing Kanban request")
        frame = json.dumps([operation, (ts, *args)], ensure_ascii=False, allow_nan=False)
        self._socket.sendall(frame.encode() + b"\n")
        return self._reply()

    def add(self, ts, key, role, data, parents=()):
        if role not in ROLES or not key or key != key.strip():
            raise ValueError("invalid role or task key")
        self._call("add", ts, key, role, data, parents)

    def cards(self, ts):
        return {key: Card(**item) for key, item in self._call("cards", ts).items()}

    def claim(self, ts, key):
        return self._call("claim", ts, key)

    def finish(self, ts, key, run_id, result):
        return type(run_id) is int and self._call("finish", ts, key, run_id, result)

    def recover(self, ts):
        self._call("recover", ts)

    def cancel(self, ts):
        self._call("cancel", ts)

    def comment(self, ts, key, author, text):
        self._call("comment", ts, key, author, text)

    def comments(self, ts, key):
        return [(author, text) for author, text in self._call("comments", ts, key)]
