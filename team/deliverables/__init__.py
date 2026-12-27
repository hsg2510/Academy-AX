"""Atomic, immutable local reports and one Slack upload per report."""

import hashlib
import json
import os
import re
import tempfile
from pathlib import Path

from ..contracts import Message
from ..settings import CHANNEL, STATE, TEAM
from .presentation import html, pdf

LIMIT = 20 * 1024 * 1024
PNG = b"\x89PNG\r\n\x1a\n"


def _hash(data):
    return hashlib.sha256(data).hexdigest()


def _folder(folder, key):
    if not isinstance(key, str) or not re.fullmatch("[a-f0-9]{12}", key):
        raise ValueError("invalid task key")
    target = folder / "outputs" / key
    if target.resolve() != target or not folder.is_dir():
        raise ValueError("unsafe report path")
    return target


def _check(path):
    if (
        path.resolve() != path
        or not path.is_file()
        or path.stat().st_nlink != 1
        or path.stat().st_size > LIMIT
    ):
        raise ValueError("unsafe output")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as stream:
        return stream.read(LIMIT + 1)


def attachment_name(path: Path, key: str) -> bool:
    return path.stem == "AX-" + key and path.suffix in (".md", ".html", ".pdf", ".patch", ".png")


def _verified(folder, key, paths):
    target = _folder(folder, key)
    if not 1 <= len(paths) <= 4 or len(paths) != len(set(paths)):
        raise ValueError("invalid attachments")
    receipt = json.loads(_check(target / "manifest.json"))
    files = []
    for path in paths:
        if path.parent != target or not attachment_name(path, key):
            raise ValueError("outside report")
        data = _check(path)
        digest = _hash(data)
        if digest != receipt["hashes"].get(path.name):
            raise ValueError("report changed")
        if path.suffix == ".png" and (not data.startswith(PNG) or digest != receipt["input"]):
            raise ValueError("preview changed")
        files.append({"filename": path.name, "title": path.name, "file": data})
    return receipt["input"], files


def _build(key, title, body, formats, patch):
    for fmt in formats:
        if fmt == "html":
            data = html(key, title, body)
        elif fmt == "pdf":
            data = pdf(key, title, body)
        else:
            # Neutralize HTML and inline Markdown embeds without discarding original source identifiers.
            md = body.replace("<", "&lt;").replace(">", "&gt;").replace("![", "! [")
            data = f"# {title.replace('<', '&lt;').replace('![', '! [')}\n\nAcademy-AX · 검토안 · {key}\n\n{md}\n".encode()
        yield fmt, data
    if patch:
        yield "patch", patch.encode()


def render(
    folder: Path, key: str, title: str, body: str, formats: list[str], patch: str = ""
) -> list[Path]:
    target = _folder(folder, key)
    if (
        not isinstance(formats, (list, tuple))
        or any(f not in ("md", "html", "pdf") for f in formats)
        or len(set(formats)) != len(formats)
        or not (formats or patch)
    ):
        raise ValueError("invalid report format")
    if (
        not all(isinstance(s, str) and "\x00" not in s for s in (title, body, patch))
        or len(body) > 500000
        or len(patch) > 2000000
    ):
        raise ValueError("invalid content")
    title = " ".join(title.split())[:180] or "팀 검토 문서"
    names = ["AX-" + key + "." + f for f in formats]
    if patch:
        names.append("AX-" + key + ".patch")
    paths = [target / n for n in names]
    fingerprint = _hash(json.dumps([key, title, body, names, patch], ensure_ascii=False).encode())
    return _store(target, folder, key, paths, fingerprint, _build(key, title, body, formats, patch))


def design_preview(folder, key, png):
    if not png.startswith(PNG):
        raise ValueError("invalid preview")
    target = _folder(folder, key)
    return _store(
        target, folder, key, [target / ("AX-" + key + ".png")], _hash(png), [("png", png)]
    )


def verify_preview(folder: Path, path: Path) -> None:
    _verified(folder, path.parent.name, [path])


def _store(target, folder, key, paths, fingerprint, items):
    if target.exists():
        if _verified(folder, key, paths)[0] != fingerprint:
            raise ValueError("immutable report")
        return paths
    target.parent.mkdir(mode=0o700, exist_ok=True)
    hashes = {}
    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        stage = Path(work) / "bundle"
        stage.mkdir(mode=0o700)
        for fmt, data in items:
            name = "AX-" + key + "." + fmt
            if not 0 < len(data) <= LIMIT:
                raise ValueError("attachment size")
            hashes[name] = _hash(data)
            (stage / name).write_bytes(data)
            (stage / name).chmod(0o600)
        manifest = stage / "manifest.json"
        manifest.write_text(json.dumps({"input": fingerprint, "hashes": hashes}))
        manifest.chmod(0o600)
        stage.rename(target)
    return paths


def upload(client, message: Message, paths: list[Path]) -> None:
    if (
        message.team != TEAM
        or message.channel != CHANNEL
        or not paths
        or not re.fullmatch(r"[0-9]{10,12}\.[0-9]{6}", message.thread)
    ):
        raise ValueError("Slack channel or thread mismatch")
    _, files = _verified(STATE / TEAM / CHANNEL, paths[0].parent.name, paths)
    try:
        result = client.files_upload_v2(
            channel=CHANNEL, thread_ts=message.thread, file_uploads=files
        )
        ids = [item.get("id") for item in result.get("files", [])]
        if (
            result.get("ok") is not True
            or len(ids) != len(files)
            or len(set(ids)) != len(ids)
            or not all(ids)
        ):
            raise RuntimeError()
    except Exception:  # noqa: BLE001 - Never expose SDK errors containing upload URLs or credentials.
        raise RuntimeError("Slack 첨부 전송 여부를 원래 스레드에서 확인하세요.") from None
