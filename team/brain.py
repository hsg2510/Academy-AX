"""Orchestration for a single channel. Retrievers and generated content are disposable."""

import fcntl
import hashlib
import json
import re
from dataclasses import asdict
from datetime import datetime, timezone

from . import ingest, vault
from .archive import Versions
from .inputs import source
from .ledger import Ledger
from .retrieval import Search
from .wiki import Wiki
from .wiki.timeline import MARKER, event, stamp, summary, task_summary
from .worker import ROLES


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
                before + f"\n- {stamp} · 원문 {stats['sources']} · 위키 {stats['pages']} · {digest}\n",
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

    def for_role(self, m, role):
        if role not in ROLES:
            raise ValueError("invalid role")
        self.journal.context_scope(m)
        records, _ = self.journal.materials()
        excluded = self.journal.withdrawn(m.ts)
        past = []
        ancestor = ""
        for ts, thread, _, body, origin, draft in records:
            if stamp(ts) >= stamp(m.ts):
                continue
            if thread == m.thread and not ancestor:
                ancestor = body[:500]
            if ts in excluded:
                continue
            for owner, text in vault.responses(draft):
                if role == owner and thread != m.thread and len(past) < 3:
                    past.append(f"{origin}\n{text[:800]}")
        try:
            events = self.events(records)
            decisions = (
                summary(events, m.ts)[:3500] + "\n업무별 최근 상태\n" + task_summary(events, m.ts)[:2800]
            )
        except (OSError, ValueError):
            decisions = "결정 기록 조회 불가"
        query = re.sub(r"<(?:@|https?://)[^>]+>", " ", m.text).strip()
        question = f"{query} {ancestor} ({role} {ROLES[role][0]})"
        hits = self.lookup(question, m.ts)
        return (
            f"효력 시점의 명시적 결정이 과거 발언보다 우선한다.\n{decisions}\n"
            + "역할 기억 · 미확인 AI 초안\n"
            + "\n".join(past)
            + "\n검색 근거 · 위키는 검토 전\n"
            + hits
        )
