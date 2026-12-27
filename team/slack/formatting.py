"""Translate a small Markdown subset, escaping untrusted Slack markup as text."""

import re
from urllib.parse import urlsplit

_INLINE = (
    r"(?P<code>```[\s\S]*?(?:```|\Z)|`[^`\n]*`)"
    r"|\[(?P<label>[^\[\]\n]{1,300})\]\((?P<url>[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)\)"
    r"|(?<!\S)(?P<bare>https?://[^\s<>]+)"
)
_MARKUP = re.compile(
    _INLINE + r"|^#{1,6}[ \t]+(?P<heading>[^\n]+)" + r"|\*\*(?P<strong>[^*\n]+)\*\*",
    re.MULTILINE,
)
_CONTENT = re.compile(_INLINE)
_INVALID = re.compile(r'[\x00-\x20\x7f<>|\\@"`\u202a-\u202e\u2066-\u2069]')


def _entities(text):
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def escape(text):
    return _entities(text).replace("@", "＠")


def _web(url):
    if _INVALID.search(url):
        return False
    try:
        parsed = urlsplit(url)
        return parsed.scheme in ("http", "https") and bool(parsed.hostname) and parsed.port != 0
    except ValueError:
        return False


def _convert(match):
    if match["code"]:
        return _entities(match[0])
    if match["label"]:
        label = escape(match["label"]).replace("|", "｜")
        return f"<{escape(match['url'])}|{label}>" if _web(match["url"]) else label
    if match["bare"]:
        url = match["bare"].rstrip(".,!?:;。")
        if _web(url):
            return f"<{escape(url)}>" + match["bare"][len(url) :]
        return escape(match[0])
    body = (match["heading"] or match["strong"]).strip()
    if body.startswith("**") and body.endswith("**"):
        body = body[2:-2]
    return "*" + render(body, _CONTENT)[0] + "*"


def render(draft, pattern=_MARKUP):
    """Only the formatter can introduce raw angle brackets in the output."""
    parts = []
    start = 0
    for match in pattern.finditer(draft):
        parts.append(escape(draft[start : match.start()]))
        parts.append(_convert(match))
        start = match.end()
    parts.append(escape(draft[start:]))
    return "".join(parts), bool(start)
