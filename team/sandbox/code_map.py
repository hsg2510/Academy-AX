"""Provide only the audited map and its reference sources, never Git metadata."""

import hashlib
import io
import json
import os
import zipfile
from pathlib import Path

# Keep reviewed digests outside the Python files embedded in the map itself.
MAP = "docs/code-map.html"
LIMIT = 768 * 1024
ARCHIVE = "scripts/code-map/reviewed.zip"
MEMBERS = {
    MAP,
    "scripts/code-map/template.html",
    "scripts/code-map/core.json",
    "scripts/code-map/knowledge.json",
    "scripts/code-map/special.json",
}
PIN_FILE = "team/sandbox/map-pins.json"
INPUTS = (MEMBERS - {MAP}) | {
    PIN_FILE,
    "scripts/code-map/build.py",
    "scripts/code-map/narrative.py",
    "scripts/code-map/flows.py",
    "scripts/code-map/explain.py",
    "scripts/code-map/changes.py",
    "scripts/code-map/sandbox.json",
    "scripts/code-map/revision",
}


class MapPinsMismatch(ValueError):
    """The scanned project's verification pins are missing or different."""


def _read(root, name):
    path = root / name
    if path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1:
        raise ValueError("missing or linked code map input")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as source:
        return source.read(LIMIT + 1)


PINS = json.loads(_read(Path(__file__).resolve().parent, "map-pins.json"))
REVISION = REFERENCE = PINS["revision"]
HTML = PINS["html"]
BASELINE = f".ade/code-map/{REVISION}.json"


def _reference(repo, page):
    if repo == Path("/work/repo"):
        return _read(repo, BASELINE)
    # Extract only the reviewed snapshot. Do not walk the host tree or import its modules.
    payload = page.split('<script type="application/x-map" id="data">', 1)[1].split("</script>", 1)[0]
    data = json.loads(payload)
    source = {**data["files"], **data["headings"]}
    return json.dumps(source, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def _verified(raw, digest):
    if len(raw) > LIMIT or hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("code map input mismatch")
    return raw.decode()


def _reviewed(repo):
    raw = _read(repo, ARCHIVE)
    if len(raw) > LIMIT or hashlib.sha256(raw).hexdigest() != PINS["archive"]:
        raise ValueError("code map archive mismatch")
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        if len(names) != len(MEMBERS) or set(names) != MEMBERS:
            raise ValueError("unexpected code map members")
        if any(item.file_size > LIMIT for item in archive.infolist()):
            raise ValueError("oversized code map member")
        return {name: archive.read(name) for name in names}


def attach(repo, files):
    folder = "scripts/code-map/"
    if not any(name.startswith(folder) for name in files) and not (repo / folder).exists():
        return
    manifest = json.loads(files.get(folder + "sandbox.json", "{}"))
    if files.get(folder + "revision", "").strip() != REVISION or manifest != {
        "revision": REVISION,
        "sha256": REFERENCE,
    }:
        raise ValueError("unapproved code map revision")
    try:
        pins = json.loads(files.get(PIN_FILE, "{}"))
    except json.JSONDecodeError:
        raise MapPinsMismatch("missing or changed pins") from None
    if pins != PINS:
        raise MapPinsMismatch("missing or changed pins")
    inputs = {MAP: _read(repo, MAP)} if repo == Path("/work/repo") else _reviewed(repo)
    page = _verified(inputs.pop(MAP), HTML)
    source = _verified(_reference(repo, page), REFERENCE)
    files.update({name: raw.decode() for name, raw in inputs.items()})
    files.update({MAP: page, BASELINE: source})
