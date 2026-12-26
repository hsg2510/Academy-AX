"""Isolated official Codex MCP client. No agent turns and no caller-supplied endpoints."""

import base64
import io
import json
import os
import re
import select
import subprocess
import tempfile
import time
from contextlib import contextmanager
from pathlib import Path

from ..budget import remaining
from ..settings import ROOT

HOME = ROOT / "ux-figma"
CONFIG = HOME / "codex"
BINDING = HOME / "file.json"
TOOLS = {"create_session", "use_figma", "get_screenshot", "create_new_file", "whoami"}
KEY = re.compile("[A-Za-z0-9]{1,100}")
NODE = re.compile("[0-9]+:[0-9]+")


def _private(path):
    meta = path.stat()
    if path.resolve() != path or meta.st_uid != os.getuid() or meta.st_mode & 0o077:
        raise ValueError("unsafe Figma configuration")


def bound_file(path=BINDING):
    _private(path)
    key = json.loads(path.read_text())["file_key"]
    if not KEY.fullmatch(key):
        raise ValueError("invalid Figma key")
    return key


class FigmaQuota(RuntimeError):
    """Figma refused an operation at the plan limit."""


def _quota(response):
    if response.get("isError") and any(
        "tool call limit" in block.get("text", "").lower() for block in response.get("content", [])
    ):
        raise FigmaQuota("Figma MCP quota")


def obj(response):
    _quota(response)
    if response.get("isError"):
        raise ValueError("Figma call failed")
    data = response.get("structuredContent")
    if not isinstance(data, dict):
        for block in response["content"]:
            if block.get("type") == "text":
                try:
                    value = json.loads(block["text"])
                except ValueError:
                    continue
                if isinstance(value, dict):
                    return value
        raise ValueError("no Figma object")
    return data


class RPC:
    def __init__(self, process, cwd):
        self.p = process
        self.buf = bytearray()
        self.seq = 0
        self.call(
            "initialize",
            clientInfo=dict(name="ax_ux", version="1.0.0"),
            capabilities=dict(experimentalApi=True),
        )
        self.send(dict(method="initialized", params={}))
        result = self.call(
            "thread/start", ephemeral=True, sandbox="read-only", approvalPolicy="never", cwd=cwd
        )
        self.thread = result["thread"]["id"]
        entries = self.call("mcpServerStatus/list", serverName="figma", threadId=self.thread)["data"]
        (server,) = entries
        if server["name"] != "figma" or not TOOLS.issubset(server["tools"]):
            raise ValueError("Figma MCP tools unavailable")

    def send(self, msg):
        self.p.stdin.write(json.dumps(msg, ensure_ascii=False).encode() + b"\n")
        self.p.stdin.flush()

    def call(self, method, **params):
        self.seq += 1
        self.send(dict(method=method, id=self.seq, params=params))
        end = time.monotonic() + remaining(100)
        while True:
            while b"\n" not in self.buf:
                wait = end - time.monotonic()
                if wait <= 0 or not select.select([self.p.stdout], [], [], wait)[0]:
                    raise TimeoutError("Figma timeout")
                buf = os.read(self.p.stdout.fileno(), 65536)
                if not buf or len(self.buf) + len(buf) > 24_000_000:
                    raise ValueError("invalid MCP response")
                self.buf.extend(buf)
            row, _, self.buf = self.buf.partition(b"\n")
            message = json.loads(row)
            if "id" not in message:
                continue
            if "method" in message or message["id"] != self.seq or "error" in message:
                raise ValueError("unexpected MCP RPC")
            return message["result"]

    def tool(self, name, **arguments):
        if name not in TOOLS:
            raise ValueError("unexpected MCP tool")
        return self.call(
            "mcpServer/tool/call", threadId=self.thread, server="figma", tool=name, arguments=arguments
        )


@contextmanager
def rpc():
    for path in (HOME, CONFIG, CONFIG / "config.toml", CONFIG / ".credentials.json"):
        _private(path)
    if (CONFIG / "config.toml").read_text() != Path(__file__).with_name("config.toml").read_text():
        raise ValueError("unexpected Figma configuration")
    env = dict(HOME=str(HOME), CODEX_HOME=str(CONFIG), PATH="/usr/bin:/bin", LANG="en_US.UTF-8")
    with tempfile.TemporaryDirectory() as tmp:
        with subprocess.Popen(
            [str(Path.home() / ".local/bin/codex"), "app-server"],
            cwd=tmp,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            env=env,
        ) as p:
            try:
                yield RPC(p, tmp)
            finally:
                p.terminate()
                try:
                    p.wait(3)
                except subprocess.TimeoutExpired:
                    p.kill()


def preview(response, snapshot):
    from PIL import Image

    _quota(response)
    if response.get("isError"):
        raise ValueError("capture failed")
    (block,) = [b for b in response["content"] if b.get("type") == "image"]
    raw = base64.b64decode(block["data"], validate=True)
    with Image.open(io.BytesIO(raw), formats=["PNG", "JPEG", "WEBP"]) as img:
        w, h = img.size
        if (
            min(w, h) < 32
            or w * h > 12_000_000
            or abs(w * snapshot["height"] / (h * snapshot["width"]) - 1) > 0.04
        ):
            raise ValueError("screenshot dimension mismatch")
        rgba = img.convert("RGBA")
        bg = Image.new("RGB", img.size, "white")
        bg.paste(rgba, mask=rgba.getchannel("A"))
        if max(high - low for low, high in bg.getextrema()) < 40:
            raise ValueError("blank screenshot")
        out = io.BytesIO()
        bg.save(out, format="PNG")
        return out.getvalue()


class Canvas:
    def __init__(self, server, key):
        self.server = server
        self.key = key
        session = obj(
            server.tool("create_session", fileKey=key, description="Academy AX UX · 화면 설계 및 검증")
        )
        if not isinstance(session.get("sessionId"), str) or not session["sessionId"]:
            raise ValueError("no Figma session")
        self.target = dict(fileKey=key, sessionId=session["sessionId"])

    def write(self, tree, previous, tag):
        from .render import write_script

        code = write_script(tree, previous, tag)
        result = obj(
            self.server.tool(
                "use_figma",
                **self.target,
                code=code,
                description="AX UX 관리 화면 새 버전 생성",
                skillNames="figma-use,figma-generate-design",
            )
        )
        node = result["node"]
        if not NODE.fullmatch(node) or previous and previous["node"] == node:
            raise ValueError("unverified new node")
        return node

    def read(self, node):
        from .render import read_script

        return obj(
            self.server.tool(
                "use_figma",
                **self.target,
                code=read_script(node),
                description="AX UX 관리 프레임 구조 및 실측값 확인",
                skillNames="figma-use",
            )
        )

    def capture(self, node, snapshot):
        # This bridge never downloads arbitrary URLs supplied in tool output.
        response = self.server.tool(
            "get_screenshot", **self.target, nodeId=node, enableBase64Response=True
        )
        return preview(response, snapshot)


@contextmanager
def connect():
    key = bound_file()
    with rpc() as server:
        yield Canvas(server, key)


def setup():
    """Only an explicit local setup can provision a new draft, never a Slack message."""
    if BINDING.exists():
        return dict(file=bound_file(), created=False)
    with rpc() as server:
        plans = obj(server.tool("whoami"))["whoami"]["plans"]
        if len(plans) != 1:
            raise ValueError("select a single Figma team before setup")
        with BINDING.open("x") as marker:
            BINDING.chmod(0o600)
            data = obj(
                server.tool(
                    "create_new_file",
                    fileName="Academy-AX · AX UX",
                    planKey=plans[0]["key"],
                    editorType="design",
                )
            )
            marker.write(json.dumps({"file_key": data["file_key"]}))
    return dict(file=bound_file(), created=True)
