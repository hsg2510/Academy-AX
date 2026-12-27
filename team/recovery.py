"""Portable backup of authoritative channel data. Restore only to a new folder."""

import hashlib
import json
import re
import shutil
import sqlite3
import tempfile
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

from .deliverables import attachment_name, verify_preview
from .ingest.store import audit as check_intake
from .retrieval import _passages
from .vault import lint
from .vault import mirror_body as _mirror
from .wiki.notes import digest
from .wiki.timeline import event


def _files(folder):
    for p in sorted(folder.rglob("*")):
        if p.is_symlink() or p.resolve() != p:
            raise ValueError("unsafe backup path")
        if p.is_file():
            if p.stat().st_nlink != 1:
                raise ValueError("linked file")
            yield p.relative_to(folder)


def _hash(path):
    h = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 128), b""):
            h.update(chunk)
    return h.hexdigest()


def _manifest(folder):
    return {str(p): _hash(folder / p) for p in _files(folder) if str(p) != "manifest.json"}


def _check(folder):
    if folder.resolve() != folder or (folder / "manifest.json").is_symlink():
        raise ValueError("unsafe snapshot")
    expected = json.loads((folder / "manifest.json").read_text())
    if expected != _manifest(folder) or "journal.sqlite3" not in expected:
        raise ValueError("snapshot mismatch")
    # Older snapshots omitted previews, so validate the files present without requiring a PNG.
    for name in expected:
        path = Path(name)
        if path.parts[0] == "outputs" and path.suffix == ".png":
            verify_preview(folder, folder / path)
    with closing(
        sqlite3.connect((folder / "journal.sqlite3").as_uri() + "?mode=ro", uri=True)
    ) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("damaged database")
        db.execute("SELECT ts FROM messages LIMIT 1")
    if "collab.sqlite3" in expected:
        with closing(
            sqlite3.connect((folder / "collab.sqlite3").as_uri() + "?mode=ro&immutable=1", uri=True)
        ) as db:
            if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise ValueError("damaged collaboration board")
            db.execute("SELECT id FROM tasks LIMIT 1")
    if check_intake(folder):
        raise ValueError("intake damaged")


def _include(path):
    if any(p.startswith(".") for p in path.parts):
        return False
    area = path.parts[0]
    if area == "outputs":
        return (
            len(path.parts) == 3
            and bool(re.fullmatch("[0-9a-f]{12}", path.parts[1]))
            and (path.name == "manifest.json" or attachment_name(path, path.parts[1]))
        )
    if area == "Brain":
        return path.suffix in (".md", ".txt")
    if area == "history.git":
        return "hooks" not in path.parts and path.suffix != ".lock"
    if area == "intake":
        return path.suffix in (".bin", ".json", ".txt")
    return (
        str(path) in ("cache/wiki/state.json", "cache/search/terms.json")
        or path.parent == Path("cache/imports")
        and path.suffix == ".json"
    )


def backup(journal, base, *, daily=False):
    base = Path(base).expanduser().absolute()
    if base.resolve() != base or base.is_relative_to(journal.folder):
        raise ValueError("separate backup path required")
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    name = now.strftime("daily-%Y%m%d" if daily else "manual-%Y%m%dT%H%M%S%f")
    target = base / name
    if daily and target.exists():
        _check(target)
        return target
    with tempfile.TemporaryDirectory(dir=base) as tmp:
        dest = Path(tmp) / "data"
        dest.mkdir(mode=0o700)
        with journal.transaction() as db, closing(sqlite3.connect(dest / "journal.sqlite3")) as out:
            db.backup(out)
        from .kanban import database_path

        board = database_path(journal.folder)
        if board.exists():
            with (
                closing(sqlite3.connect(board.as_uri() + "?mode=ro", uri=True)) as db,
                closing(sqlite3.connect(dest / board.name)) as out,
            ):
                db.backup(out)
            (dest / board.name).chmod(0o600)
        for area in (
            "Brain",
            "intake",
            "outputs",
            "cache/wiki",
            "cache/imports",
            "history.git",
            "cache/search/terms.json",
        ):
            folder = journal.folder / area
            if not folder.exists():
                continue
            if folder.resolve() != folder:
                raise ValueError("linked directory")
            paths = (folder / p for p in _files(folder)) if folder.is_dir() else [folder]
            for p in paths:
                rel = p.relative_to(journal.folder)
                if not _include(rel):
                    continue
                out = dest / rel
                out.parent.mkdir(exist_ok=True, parents=True)
                shutil.copyfile(p, out)
        (dest / "manifest.json").write_text(json.dumps(_manifest(dest), sort_keys=True))
        _check(dest)
        dest.rename(target)
    if daily:
        old = sorted(
            p for p in base.iterdir() if re.fullmatch("daily-[0-9]{8}", p.name) and p.is_dir()
        )
        for p in old[:-7]:
            if p < target:
                _check(p)
                shutil.rmtree(p)
    return target


def restore(snapshot, dest):
    snapshot = Path(snapshot).expanduser().absolute()
    dest = Path(dest).expanduser().absolute()
    if dest.exists() or dest.resolve() != dest or dest.is_relative_to(snapshot):
        raise ValueError("new restore directory required")
    _check(snapshot)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        stage = Path(tmp) / "verify"
        shutil.copytree(snapshot, stage, symlinks=True)
        _check(stage)
        stage.chmod(0o700)
        stage.rename(dest)
    return dest


def audit(brain):
    issues = check_intake(brain.journal.folder)
    with brain.journal.transaction() as db:
        if db.execute("pragma integrity_check").fetchone()[0] != "ok":
            issues.append("journal")
    try:
        sources = brain.collect()
        for s in sources:
            p = brain.folder / "raw" / s.kind / (s.key + ".md")
            if p.resolve() != p or not p.exists() or p.read_text() != _mirror(s):
                issues.append("raw/" + s.key)
        issues.extend("link/" + p + "/" + ref for p, ref in lint(brain.folder))
        for name, key in brain.wiki._load().get("files", {}).items():
            path = brain.wiki._path(name)
            if not path or not path.exists() or digest(path.read_text()) != key:
                issues.append("wiki/" + name)
        records, ready = brain.engine._read()
        active = [s for s in sources if s.kind != "draft" and not event(s)] + brain.wiki.pages()
        expected = dict(_passages(active))
        if not ready or not records or expected.keys() != records.keys():
            issues.append("search/manifest")
        for k, r in records.items():
            chunk = brain.engine.chunks / (k + ".md")
            if (
                len(r.get("vec", [])) != 384
                or not chunk.exists()
                or chunk.is_symlink()
                or chunk.read_text() != r["text"]
                or expected.get(k, {}).get("data") != r["data"]
            ):
                issues.append("chunk/" + k)
        index = brain.engine.root / "qmd/academy.sqlite"
        with closing(sqlite3.connect(index.as_uri() + "?mode=ro", uri=True)) as conn:
            if conn.execute("pragma integrity_check").fetchone()[0] != "ok":
                issues.append("qmd/database")
            live = {
                Path(r[0]).stem
                for r in conn.execute(
                    "SELECT path FROM documents WHERE active=1 AND collection='brain'"
                )
            }
            if live != records.keys():
                issues.append("qmd/documents")
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error) as err:
        issues.append(type(err).__name__)
    return dict(ok=not issues, issues=issues)
