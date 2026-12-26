"""Explicit imports. Never resolve a Slack message as a local filesystem path."""

import json
import re
from pathlib import Path
from urllib.parse import urlsplit

from .extract import extract as decode
from .net import MAX_BYTES, fetch, slack_get
from .store import audit, save, sources

__all__ = ["audit", "ingest_url", "ingest_file", "ingest_slack", "sources"]


def ingest_url(folder, url):
    kind, raw = fetch(url)
    parts = urlsplit(url)
    chat = parts.hostname in ("chatgpt.com", "chat.openai.com") and parts.path.startswith("/share/")
    title, text = decode(raw, kind, parts.hostname, chat=chat)
    return save(folder, url, url, title, text, raw)


def ingest_file(folder, path):
    p = Path(path).expanduser().absolute()
    if p.is_symlink() or not p.is_file() or p.stat().st_nlink != 1 or p.stat().st_size > MAX_BYTES:
        raise ValueError("unsupported file")
    with p.open("rb") as stream:
        raw = stream.read(MAX_BYTES + 1)
    kind = {
        ".html": "text/html",
        ".htm": "text/html",
        ".md": "text/markdown",
        ".txt": "text/plain",
        ".csv": "text/csv",
    }.get(p.suffix.lower(), "")
    title, text = decode(raw, kind, p.name)
    return save(folder, "file/" + p.name, str(p.resolve()), title, text, raw)


def ingest_slack(folder, file_id, token, channel):
    if not re.fullmatch("F[A-Z0-9]{1,32}", file_id) or not re.fullmatch("C[A-Z0-9]{1,32}", channel):
        raise ValueError("invalid Slack id")
    _, payload = slack_get("https://slack.com/api/files.info?file=" + file_id, token)
    response = json.loads(payload)
    if not response.get("ok"):
        raise PermissionError("Slack files:read and file access required")
    row = response["file"]
    membership = row.get("channels", [])
    public = row.get("shares", {}).get("public", {})
    if not (
        (isinstance(membership, list) and channel in membership)
        or (isinstance(public, dict) and public.get(channel))
    ):
        raise ValueError("file outside scoped channel")
    if row.get("id") != file_id or row.get("is_external"):
        raise ValueError("unsupported file")
    url = row.get("url_private_download") or row["url_private"]
    kind, raw = slack_get(url, token)
    if "html" in kind.lower():
        raise ValueError("unexpected Slack response")
    title, text = decode(raw, row.get("mimetype") or kind, row.get("name") or file_id)
    origin = "slack-file/" + channel + "/" + file_id
    return save(folder, origin, origin, title, text, raw)
