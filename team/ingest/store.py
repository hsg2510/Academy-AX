"""Content addressed objects. Each immutable receipt links a source to both representations."""

import hashlib
import json
import re
import time
from pathlib import Path
from tempfile import NamedTemporaryFile

from team.knowledge import Source


def digest(data):
    return hashlib.sha256(data).hexdigest()


def _root(folder):
    root = Path(folder).absolute() / "intake"
    if root.resolve() != root:
        raise ValueError("unsafe intake")
    return root


def _check(path):
    if path.resolve() != path or (path.exists() and (not path.is_file() or path.stat().st_nlink != 1)):
        raise ValueError("unsafe input")
    return path


def _write(dirpath, name, data):
    target = _check(dirpath / name)
    if target.exists():
        if target.read_bytes() != data:
            raise ValueError("object mismatch")
        return
    dirpath.mkdir(exist_ok=True, parents=True, mode=0o700)
    with NamedTemporaryFile(dir=dirpath, delete=False) as out:
        out.write(data)
    Path(out.name).replace(target)


def _read(record):
    data = _check(record).read_bytes()
    if digest(data) != record.stem:
        raise ValueError("record mismatch")
    row = json.loads(data)
    if not isinstance(row, dict) or any(
        not isinstance(row.get(k), str) or not row[k]
        for k in ("title", "origin", "identity", "ts", "object", "text")
    ):
        raise ValueError("invalid record")
    if not re.fullmatch(r"[0-9]{10,11}\.[0-9]{6}", row["ts"]):
        raise ValueError("invalid timestamp")
    for key in ("object", "text", "identity"):
        if not re.fullmatch("[0-9a-f]{64}", row[key]):
            raise ValueError("invalid object")
    return row


def _records(root):
    if (root / "records").resolve() != root / "records":
        raise ValueError("invalid records directory")
    return sorted((root / "records").glob("*.json"))


def _current(root):
    current = {}
    for receipt in _records(root):
        row = _read(receipt)
        if row["ts"] > current.get(row["identity"], {}).get("ts", ""):
            current[row["identity"]] = row
    return current


def _text(root, key):
    data = _check(root / "text" / (key + ".txt")).read_bytes()
    if digest(data) != key:
        raise ValueError("text mismatch")
    return data.decode()


def _source(root, group):
    group = sorted(group, key=lambda r: r["ts"])
    row = group[0]
    key = row["text"]
    origins = " · ".join(dict.fromkeys(item["origin"] for item in group))
    return Source(key[:24], "external", row["title"], _text(root, key), origins, ts=group[-1]["ts"])


def sources(folder):
    root = _root(folder)
    groups = {}
    for row in _current(root).values():
        groups.setdefault(row["text"], []).append(row)
    for key in sorted(groups):
        yield _source(root, groups[key])


def save(folder, origin, identity, title, text, raw):
    root = _root(folder)
    data = text.encode()
    row = dict(
        identity=digest(identity.encode()),
        origin=origin,
        title=title,
        object=digest(raw),
        text=digest(data),
    )
    _write(root / "objects", row["object"] + ".bin", raw)
    _write(root / "text", row["text"] + ".txt", data)
    current = _current(root)
    previous = current.get(row["identity"])
    if not previous or any(previous[k] != v for k, v in row.items()):
        row["ts"] = f"{time.time():.6f}"
        payload = json.dumps(row, ensure_ascii=False, sort_keys=True).encode()
        _write(root / "records", digest(payload) + ".json", payload)
        current[row["identity"]] = row
    return _source(root, [r for r in current.values() if r["text"] == row["text"]])


def audit(folder):
    issues = []
    try:
        root = _root(folder)
        receipts = _records(root)
    except (ValueError, OSError):
        return ["unsafe intake directory"]
    seen = set()
    for path in receipts:
        try:
            row = _read(path)
            seen.update((row["text"] + ".txt", row["object"] + ".bin"))
            _text(root, row["text"])
            raw = _check(root / "objects" / (row["object"] + ".bin"))
            if digest(raw.read_bytes()) != row["object"]:
                raise ValueError("object mismatch")
        except (ValueError, KeyError, TypeError, OSError):
            issues.append("intake/" + path.name)
    for name, pattern in [("objects", "*.bin"), ("text", "*.txt")]:
        directory = root / name
        if directory.resolve() != directory:
            issues.append("unsafe " + name)
            continue
        issues.extend("orphan intake/" + p.name for p in directory.glob(pattern) if p.name not in seen)
    return issues
