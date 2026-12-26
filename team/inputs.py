"""Scoped read adapters. Only validated, complete responses replace a source snapshot."""

import hashlib
import json
import re
import subprocess
from dataclasses import asdict
from pathlib import Path
from urllib.request import Request, urlopen

from .knowledge import Source

REPO = "hsg2510/Academy-AX"


def source(kind, title, text, origin, **meta):
    if not all(isinstance(s, str) and s.strip() for s in (kind, title, text, origin)):
        raise ValueError("invalid source")
    key = hashlib.sha256((kind + "\0" + origin + "\0" + meta.get("role", "")).encode()).hexdigest()[:24]
    return Source(key, kind, title, text, origin, **meta)


def _gh(path):
    out = subprocess.run(
        ["/opt/homebrew/bin/gh", "api", "--method", "GET", "repos/" + REPO + path],
        capture_output=True,
        timeout=35,
        check=True,
    )
    return json.loads(out.stdout)


def github(read=_gh):
    info = read("")
    if not isinstance(info, dict) or type(info.get("size")) != int:
        raise ValueError("invalid repository")
    issues = read("/issues?state=all&per_page=100&sort=updated")
    commits = read("/commits?per_page=100") if info["size"] else []
    if not isinstance(issues, list) or not isinstance(commits, list):
        raise ValueError("invalid result")
    prefix = "https://github.com/" + REPO + "/"
    results = []
    for row in issues + commits:
        if not isinstance(row, dict) or not str(row.get("html_url", "")).startswith(prefix):
            raise ValueError("repository mismatch")
        if "sha" in row:
            title = "commit " + row["sha"][:10]
            content = row["commit"]["message"]
        else:
            title = (
                ("PR " if "pull_request" in row else "issue ") + str(row["number"]) + " " + row["title"]
            )
            content = row["state"] + "\n" + (row.get("body") or "")
        results.append(source("github", title, content, row["html_url"]))
    return results


def _figma(key, token):
    request = Request(
        "https://api.figma.com/v1/files/" + key + "?depth=3", headers={"X-Figma-Token": token}
    )
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read(20_000_000))


def figma(key, token, read=_figma):
    if not re.fullmatch("[a-zA-Z0-9]{1,100}", key) or not token:
        raise ValueError("Figma key and FIGMA_TOKEN required")
    data = read(key, token)

    def flatten(node, level=0):
        if not isinstance(node, dict) or not isinstance(node.get("name"), str) or level > 3:
            raise ValueError("bad node")
        yield "  " * level + "- " + node["name"]
        for child in node.get("children", []):
            yield from flatten(child, level + 1)

    if not isinstance(data, dict):
        raise ValueError("bad file")
    return source(
        "figma",
        data["name"],
        "\n".join(flatten(data["document"])),
        "https://www.figma.com/design/" + key,
    )


def persist(cache: Path, name: str, sources):
    if not re.fullmatch("github|figma-[a-zA-Z0-9]+", name):
        raise ValueError("unknown input")
    target = cache / "imports"
    target.mkdir(exist_ok=True, parents=True)
    if target.resolve() != target:
        raise ValueError("unsafe cache")
    path = target / (name + ".json")
    from tempfile import NamedTemporaryFile

    with NamedTemporaryFile(dir=target, mode="w", delete=False) as tmp:
        json.dump([asdict(s) for s in sources], tmp)
    Path(tmp.name).replace(path)


def imported(cache):
    for path in sorted((cache / "imports").glob("*.json")):
        if path.resolve() != path:
            continue
        for row in json.loads(path.read_text()):
            if row["kind"] not in ("github", "figma"):
                raise ValueError("unexpected imported source")
            yield source(row["kind"], row["title"], row["text"], row["origin"])
