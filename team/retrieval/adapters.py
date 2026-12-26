"""Two local adapters. All channel data travels via stdin or the channel cache."""

import json
import math
import re
import subprocess
from pathlib import Path

TOOLS = Path.home() / ".local/share/academy-ax/search-tools"
NODE = Path.home() / ".local/share/fnm/node-versions/v24.22.1/installation/bin/node"


def run(args, home, body="", timeout=25):
    result = subprocess.run(
        [str(NODE), *args],
        cwd=TOOLS,
        text=True,
        input=body,
        timeout=timeout,
        check=True,
        capture_output=True,
        env=dict(
            HOME=str(home),
            XDG_CACHE_HOME=str(home),
            QMD_CONFIG_DIR=str(home),
            PATH=f"{NODE.parent}:/usr/bin:/bin",
            LANG="en_US.UTF-8",
        ),
    )
    return result.stdout


def qmd(root: Path, terms: str = "") -> list:
    base = [str(TOOLS / "node_modules/.bin/qmd"), "--index", "academy"]
    if not terms:
        run([*base, "update"], root, timeout=100)
        return []
    response = run([*base, "search", terms, "--json", "-n", "24"], root)
    if not response.strip().startswith("["):
        return []
    names = []
    for row in json.loads(response):
        url = row.get("file") if isinstance(row, dict) else None
        match = (
            re.fullmatch(r"qmd://brain/([a-f0-9]{64})[.]md(?:[?].*)?", url or "")
            if isinstance(url, str)
            else None
        )
        if match:
            names.append(match.group(1))
    return names


def embed(inputs):
    response = run(
        [str(Path(__file__).with_name("embed.mjs").resolve())], TOOLS, json.dumps(inputs), timeout=150
    )
    vectors = json.loads(response)
    if not isinstance(vectors, list) or len(inputs) != len(vectors):
        raise ValueError("embedding count mismatch")
    for vector in vectors:
        if (
            not isinstance(vector, list)
            or len(vector) != 384
            or not all(type(x) in (float, int) and math.isfinite(x) for x in vector)
        ):
            raise ValueError("invalid embedding")
    return vectors
