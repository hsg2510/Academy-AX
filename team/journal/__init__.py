"""A channel owns its inbox, evidence and generated views."""

import json
import os
import re
import sqlite3
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Optional

from team.contracts import Message
from team.worker import ROLES, usable_draft

from .evidence import build_context, label, snapshot


def diagnostics(results):
    """Keep report text, command arguments and patches out of operational summaries."""
    return {
        role: dict(
            actions=row.get("actions", []),
            error=row.get("error"),
            issues=[dict(stage=i["stage"], error=i["error"]) for i in row.get("issues", [])],
        )
        for role, row in json.loads(results).items()
        if role in ROLES
    }


def _read_docs(repo: Path):
    files = [repo / "README.md", repo / "AGENTS.md"]
    if not (repo / "docs").is_symlink():
        for base, _, names in os.walk(repo / "docs", followlinks=False):
            files.extend(Path(base) / name for name in names if name.endswith(".md"))
    for path in sorted(files):
        if path.is_file() and path.resolve() == path:
            yield path.relative_to(repo).as_posix(), path.read_text(encoding="utf-8")


class Journal:
    def __init__(self, root: Path, team: str, channel: str):
        for name in (team, channel):
            if not re.fullmatch(r"[a-zA-Z0-9_-]+", name):
                raise ValueError("잘못된 Slack ID")
        self._scope = team, channel
        self._folder = root.resolve() / team / channel
        if self._folder.resolve() != self._folder:
            raise ValueError("저장 경로에 심볼릭 링크가 있습니다")
        self._folder.mkdir(mode=0o700, parents=True, exist_ok=True)
        with self._connect() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS messages(
                ts TEXT PRIMARY KEY, thread TEXT, author TEXT, body TEXT, label TEXT,
                source TEXT, state TEXT DEFAULT 'pending', draft TEXT DEFAULT '')""")
            db.execute("CREATE INDEX IF NOT EXISTS ready ON messages(state, ts)")
            db.execute("CREATE TABLE IF NOT EXISTS docs(path TEXT PRIMARY KEY, body TEXT)")

            db.execute("""CREATE TABLE IF NOT EXISTS products(
                id TEXT PRIMARY KEY,ts TEXT UNIQUE,role TEXT,origin TEXT,body TEXT,state TEXT)""")
            db.execute("""CREATE TABLE IF NOT EXISTS reviews(
                ts TEXT PRIMARY KEY, id TEXT, state TEXT, actor TEXT, origin TEXT)""")
            db.execute("""CREATE TABLE IF NOT EXISTS collaboration_clocks(
                ts TEXT, role TEXT, deadline REAL, PRIMARY KEY(ts,role))""")
            db.execute("""CREATE TABLE IF NOT EXISTS collaboration_posts(
                ts TEXT, event TEXT, role TEXT, state TEXT, PRIMARY KEY(ts,event))""")
            db.execute("CREATE TABLE IF NOT EXISTS jobs(ts TEXT PRIMARY KEY,kind TEXT,arg TEXT)")
            db.execute(
                "CREATE TABLE IF NOT EXISTS held_jobs(ts TEXT PRIMARY KEY,error TEXT NOT NULL)"
            )

            db.execute("""CREATE TABLE IF NOT EXISTS runs(
                ts TEXT PRIMARY KEY, results TEXT, delivery TEXT)""")

    @contextmanager
    def _connect(self):
        with closing(sqlite3.connect(self._folder / "journal.sqlite3")) as db, db:
            db.row_factory = sqlite3.Row
            yield db

    @staticmethod
    def _withdrawn(db, at):
        return {
            row[0]
            for row in db.execute(
                """SELECT p.ts FROM products p JOIN reviews r ON p.id=r.id
          WHERE r.state IN ('Rejected','Superseded') AND r.ts<=?""",
                (at,),
            )
        }

    def withdrawn(self, at):
        with self._connect() as db:
            return self._withdrawn(db, at)

    def transaction(self):
        return self._connect()

    def thread_diagnostics(self, m):
        """Project only execution metadata for an author's own earlier thread requests."""
        self.context_scope(m)
        if not m.thread or m.thread == m.ts:
            return []
        with self._connect() as db:
            db.execute("BEGIN")
            excluded = self._withdrawn(db, "99999999999.999999999")
            rows = db.execute(
                """SELECT ts,results FROM messages JOIN runs USING(ts)
                   WHERE thread=? AND author=? AND state='done'
                   AND (length(ts),ts)<(length(?),?)
                   ORDER BY length(ts) DESC, ts DESC LIMIT 4""",
                (m.thread, m.user, m.ts, m.ts),
            )
            return [
                dict(ts=ts, roles=diagnostics(results))
                for ts, results in rows
                if ts not in excluded
            ]

    def message(self, row):
        return Message(*self._scope, *row[:4], row["source"].split("/archives/")[0])

    def context_scope(self, m: Message):
        if (m.team, m.channel) != self._scope:
            raise ValueError("다른 워크스페이스 또는 채널입니다")

    def receive(self, m: Message) -> bool:
        return self._insert(m, "pending")

    def archive(self, m: Message) -> bool:
        return self._insert(m, "archived")

    def _insert(self, m: Message, state: str) -> bool:
        self.context_scope(m)
        with self._connect() as db:
            return (
                db.execute(
                    """INSERT OR IGNORE INTO messages(ts, thread, author, body, label, source, state)
                   VALUES(?, ?, ?, ?, ?, ?, ?)""",
                    (m.ts, m.thread, m.user, m.text, label(m.text), m.source, state),
                ).rowcount
                == 1
            )

    def pending(self) -> Optional[Message]:
        with self._connect() as db:
            row = db.execute("""SELECT ts, thread, author, body, source FROM messages
                                WHERE state='pending' ORDER BY length(ts), ts LIMIT 1""").fetchone()
            return self.message(row) if row else None

    def finish(self, m: Message, draft: str) -> bool:
        """Only the caller that durably completed the event may attempt delivery."""
        self.context_scope(m)
        with self._connect() as db:
            return (
                db.execute(
                    "UPDATE messages SET state='done', draft=? WHERE ts=? AND state='pending'",
                    (draft, m.ts),
                ).rowcount
                == 1
            )

    def failed(self, m: Message) -> None:
        self.context_scope(m)
        with self._connect() as db:
            db.execute("UPDATE messages SET state='failed' WHERE ts=? AND state='pending'", (m.ts,))

    def retry(self) -> None:
        with self._connect() as db:
            db.execute("UPDATE messages SET state='pending' WHERE state='failed'")

    def hold(self, m: Message, error: Exception) -> bool:
        """Park an interrupted job without reissuing possible external writes."""
        self.context_scope(m)
        with self._connect() as db:
            if db.execute(
                "UPDATE messages SET state='held' WHERE ts=? AND state='queued'", (m.ts,)
            ).rowcount:
                db.execute("INSERT INTO held_jobs VALUES (?,?)", (m.ts, type(error).__name__))
                return True
            return False

    def sync(self, repo: Path) -> None:
        docs = dict(_read_docs(repo.resolve()))
        library = self._folder / "Brain" / "library"
        if library.resolve() == library:
            for path in sorted(library.glob("*.md")):
                if path.resolve() == path and path.is_file():
                    docs["library/" + path.name] = path.read_text(encoding="utf-8")
        with self._connect() as db:
            db.execute("DELETE FROM docs")
            db.executemany("INSERT INTO docs VALUES (?, ?)", docs.items())

    def context(self, m: Message) -> str:
        self.context_scope(m)
        with self._connect() as db:
            previous = db.execute(
                """SELECT ts, thread, author, body, label, source FROM messages
                   WHERE (length(ts), ts) < (length(?), ?) ORDER BY length(ts) DESC, ts DESC""",
                (m.ts, m.ts),
            )
            project = self._folder / "Brain" / "project.md"
            summary = ""
            if project.resolve() == project and project.is_file():
                summary = (
                    "project.md (시점별 정리, 최신 원문 우선)\n" + project.read_text()[:4000] + "\n"
                )
            turns = db.execute(
                """SELECT ts,source,draft FROM messages WHERE thread=? AND draft!=''
                AND (length(ts),ts)<(length(?),?) ORDER BY length(ts) DESC,ts DESC LIMIT 4""",
                (m.thread, m.ts, m.ts),
            )
            excluded = self._withdrawn(db, m.ts)
            replies = "\n".join(
                f"{link}\n{draft}"
                for ts, link, body in turns
                if ts not in excluded and (draft := usable_draft(body, link))
            )
            if replies:
                summary += "같은 스레드의 AI 검토안 (발송·사실 미확인)\n" + replies[:5400] + "\n"
            return summary + build_context(
                m, previous, db.execute("SELECT * FROM docs ORDER BY path")
            )

    def export(self) -> Path:
        with self._connect() as db:
            db.execute("BEGIN")
            return snapshot(
                self._folder / "Brain",
                db.execute("SELECT * FROM messages ORDER BY length(ts) DESC, ts DESC"),
                db.execute("SELECT * FROM docs ORDER BY path"),
            )

    @property
    def folder(self):
        return self._folder

    def materials(self):
        """A stable snapshot. Never expose connections or mutable database rows."""
        with self._connect() as db:
            db.execute("BEGIN")
            messages = db.execute("""SELECT ts,thread,author,body,source,draft FROM messages
                                    ORDER BY length(ts) DESC,ts DESC""")
            rows = tuple((*row[:-1], usable_draft(row["draft"], row["source"])) for row in messages)
            files = tuple(
                tuple(row) for row in db.execute("SELECT path,body FROM docs ORDER BY path")
            )
            return rows, files
