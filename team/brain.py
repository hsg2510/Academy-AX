"""Orchestration for a single channel. Retrievers and generated content are disposable."""

import fcntl
import hashlib
import json
from dataclasses import asdict
from datetime import datetime, timezone

from . import ingest, vault
from .archive import Versions
from .inputs import source
from .ledger import Ledger
from .retrieval import Search
from .wiki import Wiki
from .wiki.timeline import MARKER, event, summary


class Brain:
    def __init__(self, journal, model=None):
        self.journal = journal
        self.folder = journal.folder / "Brain"
        self.cache = journal.folder / "cache"
        self.cache.mkdir(mode=0o700, exist_ok=True)
        if self.cache.resolve() != self.cache:
            raise ValueError("unsafe cache")
        self.wiki = Wiki(self.folder, self.cache)
        self.engine = Search(self.cache / "search")
        self.model = model

    def collect(self):
        return [
            *vault.collect(self.journal),
            *ingest.sources(self.journal.folder),
            *Ledger(self.journal).active(),
        ]

    def refresh(self, repo, model=None, *, automatic=False):
        with (self.cache / "refresh.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.journal.sync(repo)
            vault.initialize(self.folder)
            sources = self.collect()
            vault.mirror(self.folder, sources)
            stats = self.wiki.build(sources, model, automatic=automatic)
            pages = self.wiki.pages()
            corpus = [s for s in sources if s.kind != "draft" and not event(s)] + pages
            stats.update(self.engine.index(corpus))
            stats["sources"] = len(sources)
            self.record(sources + pages, stats)
            records, _ = self.journal.materials()
            Ledger(self.journal).project(records, sources, self.events(records))
            vault.map_notes(self.folder)
            self.journal.export()
            stats["broken_links"] = vault.lint(self.folder)
            stats["revision"] = Versions(self.folder).save()
            vault.write(self.cache / "status.json", json.dumps(stats, ensure_ascii=False))
            return stats

    def record(self, sources, stats):
        log = self.folder / "log.md"
        before = log.read_text() if log.exists() else "# 지식 변경 이력\n"
        body = json.dumps([asdict(s) for s in sources], sort_keys=True)
        digest = hashlib.sha256(body.encode()).hexdigest()
        if not before.rstrip().endswith(digest):
            stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
            vault.write(
                log,
                before
                + f"\n- {stamp} · 원문 {stats['sources']} · 위키 {stats['pages']} · {digest}\n",
            )

    def lookup(self, question, ts="", as_of=""):
        try:
            active = Ledger(self.journal).active(as_of or ts)
            rows = self.engine.query(
                question,
                self.model,
                before=ts,
                as_of=as_of,
                approved_keys={s.key for s in active},
                approved_sources=active,
            )
            return "\n".join(
                f"[{s.kind}] {s.title} · {s.origin}\n{s.text}"
                for s in rows
                if not ts or not s.ts or float(s.ts) < float(ts)
            )
        except Exception:
            return ""

    def decisions(self, at=""):
        records, _ = self.journal.materials()
        return summary(self.events(records), at)

    @staticmethod
    def events(records):
        events = []
        for ts, thread, author, text, origin, _ in reversed(records):
            if not MARKER.match(text):
                continue
            item = event(
                source("slack", "Slack " + ts, text, origin, ts=ts, thread=thread, author=author)
            )
            if item:
                events.append(item)
        return events
