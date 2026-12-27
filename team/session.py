"""An isolated Hermes conversation. Only JSON travels over the private socket."""

import json
import socket
import subprocess
import sys
from contextlib import contextmanager
from multiprocessing.connection import Connection
from pathlib import Path
from tempfile import TemporaryDirectory

from .budget import remaining
from .profiles import install_role
from .settings import ROOT

PYTHON = ROOT / "hermes/.venv/bin/python"
MAX_FRAME = 16 * 1024 * 1024
START = "import sys; sys.path.insert(0,sys.argv[1]); from team.invoke import main; main()"


def program():
    return [
        str(PYTHON) if PYTHON.is_file() else sys.executable,
        "-IB",
        "-c",
        START,
        str(Path(__file__).resolve().parents[1]),
    ]


def send(channel, value):
    raw = json.dumps(value, ensure_ascii=False).encode()
    if len(raw) > MAX_FRAME:
        raise ValueError("Hermes message too large")
    channel.send_bytes(raw)


def receive(channel):
    return json.loads(channel.recv_bytes(MAX_FRAME))


def _serve(channel, prompt, decide, execute):
    send(channel, prompt)
    while channel.poll(remaining(150)):
        event, payload = receive(channel)
        if event == "answer":
            return payload
        if event == "model":
            response = decide(payload)
        elif event == "tool":
            response = execute(payload)
        else:
            raise ValueError("unknown agent event")
        send(channel, response)
    raise TimeoutError("Hermes did not respond")


def converse(role, prompt, decide, execute):
    with TemporaryDirectory() as tmp, _pair() as pair:
        parent, child = pair
        home = install_role(Path(tmp), role)
        env = dict(
            HOME=str(home.parent),
            HERMES_HOME=str(home),
            LANG="en_US.UTF-8",
            PATH="/usr/bin:/bin",
            AX_CHANNEL=str(child.fileno()),
        )
        with subprocess.Popen(
            program(),
            env=env,
            cwd=home.parent,
            pass_fds=(child.fileno(),),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        ) as process:
            child.close()
            try:
                result = _serve(parent, prompt, decide, execute)
                if process.wait(timeout=remaining(10)):
                    raise RuntimeError("Hermes conversation failed")
                return result
            except EOFError:
                raise RuntimeError("Hermes conversation interrupted") from None
            finally:
                if process.poll() is None:
                    process.kill()


@contextmanager
def _pair():
    left, right = socket.socketpair()
    with Connection(left.detach()) as channel, right:
        yield channel, right
