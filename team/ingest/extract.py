"""Text, static HTML and native document decoding. Never execute page content."""

import os
import re
import subprocess
from html.parser import HTMLParser
from pathlib import Path

from .net import MAX_BYTES


class UnsupportedPageType(ValueError):
    """Reopening a public page permits only text, never native decoding."""


class Article(HTMLParser):
    hidden = {
        "script",
        "style",
        "template",
        "noscript",
        "svg",
        "iframe",
        "canvas",
        "video",
        "audio",
        "nav",
    }
    blocks = {
        "p",
        "li",
        "br",
        "div",
        "section",
        "article",
        "h1",
        "h2",
        "h3",
        "h4",
        "tr",
        "td",
        "header",
        "main",
        "pre",
    }

    def __init__(self, chat=False):
        super().__init__()
        self.chat = chat
        self.capture = ""
        self.depth = 0
        self.skip = 0
        self.title = False
        self.heading = []
        self.lines = []

    def handle_starttag(self, tag, attrs):
        if tag in self.hidden:
            self.skip += 1
        if not self.skip:
            if self.chat:
                role = dict(attrs).get("data-message-author-role")
                if role in ("user", "assistant") and not self.capture:
                    self.lines.append("\n## 사용자\n" if role == "user" else "\n## 도우미\n")
                    self.capture = tag
                if tag == self.capture:
                    self.depth += 1
            if tag == "title":
                self.title = True
            if tag in self.blocks:
                self.lines.append("\n")

    def handle_endtag(self, tag):
        if tag in self.hidden:
            self.skip = max(0, self.skip - 1)
        if not self.skip:
            if tag == self.capture:
                self.depth -= 1
                if self.depth == 0:
                    self.capture = ""
            if tag == "title":
                self.title = False
            if tag in self.blocks:
                self.lines.append("\n")

    def handle_data(self, data):
        if not self.skip and (not self.chat or self.title or self.capture):
            target = self.heading if self.title else self.lines
            target.append(data)

    def article(self, data):
        self.feed(data)
        self.close()
        lines = [" ".join(line.split()) for line in "".join(self.lines).splitlines()]
        return " ".join("".join(self.heading).split()), "\n".join(filter(None, lines))


def native(data):
    # Script contents are fixed. No model credentials or input path in subprocess.
    env = {k: os.environ[k] for k in ("HOME", "TMPDIR") if k in os.environ}
    env.update(PATH="/usr/bin:/bin", LANG="en_US.UTF-8")
    proc = subprocess.run(
        ["/usr/bin/swift", str(Path(__file__).with_name("read.swift").resolve())],
        env=env,
        input=data,
        capture_output=True,
        timeout=240,
        check=True,
    )
    return proc.stdout.decode("utf-8")


def extract(data, kind, title, chat=False, *, page_only=False):
    if not 0 < len(data) <= MAX_BYTES:
        raise ValueError("invalid document size")
    mime = kind.partition(";")[0].strip().lower()
    binary = data.startswith((b"%PDF-", b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff"))
    if page_only and (binary or mime not in ("text/html", "text/plain", "text/markdown")):
        raise UnsupportedPageType("text pages only")
    if binary:
        text = native(data)
    elif mime in (
        "text/plain",
        "text/markdown",
        "text/html",
        "application/xhtml+xml",
        "text/csv",
        "text/x-markdown",
    ):
        charset = re.search(r";\s*charset\s*=\s*[\"']?([-a-zA-Z0-9_]+)", kind, re.I)
        encoding = charset[1].lower() if charset else "utf-8-sig"
        if encoding not in ("utf-8", "utf-8-sig", "utf8", "cp949", "euc-kr", "us-ascii", "iso-8859-1"):
            raise ValueError("unsupported charset")
        text = data.decode(encoding)
        if mime in ("text/html", "application/xhtml+xml"):
            heading, text = Article(chat).article(text)
            title = heading or title
    else:
        raise ValueError("unsupported file type")
    text = text.replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text or len(text) > 500000 or "\0" in text:
        raise ValueError("missing or oversized document")
    return " ".join(title.split())[:150] or "수집 자료", text
