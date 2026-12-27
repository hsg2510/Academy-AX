"""Operations run from a trusted local terminal, never selected by a Slack message."""

import json
import os
import re
import time
from pathlib import Path

from . import ingest, recovery
from .archive import Versions
from .brain import Brain
from .budget import task
from .inputs import figma, github, persist
from .journal import diagnostics
from .ledger import Ledger
from .model import Subscription
from .settings import CHANNEL, REPO, ROOT, STATE, TEAM
from .vault import lint, write
from .wiki.timeline import stamp


def add_parsers(commands):
    for name in ["wiki", "history", "lint", "github", "maintain", "status"]:
        commands.add_parser(name)
    commands.add_parser("design-status")
    commands.add_parser("design-library").add_argument("--published", type=Path)
    commands.add_parser("design-setup")
    commands.add_parser("decisions").add_argument("--at", default="")
    commands.add_parser("figma").add_argument("key")
    commands.add_parser("restore").add_argument("revision")
    search = commands.add_parser("search")
    search.add_argument("question")
    search.add_argument("--local", action="store_true")
    search.add_argument("--at", default="")
    commands.add_parser("audit")
    commands.add_parser("backup").add_argument("--to", type=Path)
    restore = commands.add_parser("recover")
    restore.add_argument("snapshot")
    restore.add_argument("dest")
    commands.add_parser("ingest").add_argument("input")
    commands.add_parser("deep").add_argument("question")
    commands.add_parser("reviews")


def sync_github(brain, force):
    path = brain.cache / "imports/github.json"
    if force or not path.exists() or time.time() - path.stat().st_mtime >= 1800:
        try:
            persist(brain.cache, "github", github())
        except Exception:
            if force:
                raise
            print("GitHub 갱신 보류. 이전 캐시 유지.", flush=True)


def refresh(brain, action):
    if action in ("github", "maintain"):
        sync_github(brain, action == "github")
    model = None
    if action in ("wiki", "maintain"):
        try:
            model = Subscription(STATE, Path.home())
        except (ValueError, OSError):
            if action == "wiki":
                raise
            print("인증 실패. 로컬 색인만 갱신합니다.", flush=True)
    return brain.refresh(REPO, model, automatic=action == "maintain")


def maintain(brain, action):
    if action != "maintain":
        return refresh(brain, action)
    health = {"time": time.time(), "refresh": False}
    try:
        result = refresh(brain, action)
        health["refresh"] = True
        health["audit"] = recovery.audit(brain)
    finally:
        try:
            health["backup"] = str(
                recovery.backup(brain.journal, ROOT / "backups" / TEAM / CHANNEL, daily=True)
            )
        finally:
            write(brain.cache / "maintenance.json", json.dumps(health))
    return dict(result, maintenance=health)


def operate(journal, args):
    brain = Brain(journal)
    cmd = args.action
    if cmd == "design-library":
        from .design.library import provision

        return provision(args.published)
    if cmd == "design-setup":
        from .design.client import setup

        return setup()
    if cmd == "design-status":
        from .design.design import status

        return status(journal)
    if cmd == "backup":
        return str(recovery.backup(journal, args.to or ROOT / "backups" / TEAM / CHANNEL))
    if cmd == "recover":
        return str(recovery.restore(args.snapshot, args.dest))
    if cmd == "audit":
        return recovery.audit(brain)
    if cmd == "reviews":
        return Ledger(journal).list_reviews()
    if cmd == "ingest":
        value = args.input
        s = (
            ingest.ingest_url(journal.folder, value)
            if value.startswith("https://")
            else ingest.ingest_file(journal.folder, value)
        )
        return dict(key=s.key, title=s.title, refresh=brain.refresh(REPO))
    if cmd == "deep":
        from .contracts import Message
        from .inquiry import run
        from .vault import write

        m = Message(TEAM, CHANNEL, f"{time.time():.6f}", "", "local", args.question)
        brain.model = Subscription(STATE, Path.home())
        from .attention import Context

        with task("research"):
            body = run(args.question, Context(brain, m, "research").initial(), brain.model)
        key = Ledger(journal).create(m, "research", body)
        from .journal.evidence import _quote

        target = brain.folder / "Reviews" / (key + ".md")
        write(target, _quote(body))
        return str(target)
    if cmd == "status":
        cache = brain.cache / "status.json"
        status = json.loads(cache.read_text()) if cache.exists() else {}
        health = brain.cache / "maintenance.json"
        if health.exists():
            status["maintenance"] = json.loads(health.read_text())
        with journal.transaction() as db:
            status["jobs"] = {
                r[0]: r[1] for r in db.execute("SELECT state,count(*) FROM messages GROUP BY state")
            }
            status["held_jobs"] = [
                dict(row)
                for row in db.execute(
                    "SELECT ts,kind,error FROM held_jobs JOIN jobs USING(ts) ORDER BY ts DESC"
                )
            ]
            status["collaboration_posts"] = dict(
                db.execute("SELECT state,count(*) FROM collaboration_posts GROUP BY state")
            )
            status["deliveries"] = {
                r[0]: r[1]
                for r in db.execute("SELECT delivery,count(*) FROM runs GROUP BY delivery")
            }
            status["recent_runs"] = [
                dict(ts=ts, delivery=delivery, roles=diagnostics(results))
                for ts, delivery, results in db.execute(
                    "SELECT ts,delivery,results FROM runs ORDER BY ts DESC LIMIT 8"
                )
            ]
        return status
    if cmd == "history":
        return Versions(brain.folder).history()
    if cmd == "restore":
        if not re.fullmatch("[a-f0-9]{40}", args.revision):
            raise ValueError("invalid revision")
        dest = journal.folder / ("restore-" + args.revision)
        Versions(brain.folder).restore(args.revision, dest)
        return str(dest)
    if cmd == "lint":
        return lint(brain.folder)
    if cmd == "decisions":
        return brain.decisions(args.at)
    if cmd == "search":
        if args.at:
            stamp(args.at)
        if not args.local:
            brain.model = Subscription(STATE, Path.home())
        return brain.lookup(args.question, as_of=args.at)
    if cmd == "figma":
        row = figma(args.key, os.environ.get("FIGMA_TOKEN", ""))
        persist(brain.cache, "figma-" + args.key, [row])
    return maintain(brain, cmd)
