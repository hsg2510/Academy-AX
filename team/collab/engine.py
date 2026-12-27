"""One owner under listener.lock. Hermes owns task claims and dependency state."""

import json
import sqlite3
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from threading import Event

from ..budget import TASK_SECONDS, budget, cancellation
from ..jobs import prepared, publish_results
from ..kanban import Board
from ..scope import public_topic
from ..turns import perform
from ..worker import eligible
from .graph import Graph
from .notices import Notices

BOARD_FAILURES = (OSError, RuntimeError, ValueError, TypeError, LookupError, sqlite3.Error)


def pending(j):
    with j.transaction() as db:
        rows = db.execute("""SELECT m.ts,thread,author,body,source,kind,arg,state
            FROM messages m JOIN jobs USING(ts)
            WHERE m.state IN ('queued','stopping') ORDER BY length(ts),ts""")
        return [(j.message(row), tuple(row[5:7]), row["state"]) for row in rows]


def execute(brain, m, role, data, stopped, now):
    try:
        with cancellation(stopped), budget(data["deadline"] - now()):
            if data["deadline"] <= now():
                raise TimeoutError
            return perform(brain, m, role, data)
    except (TimeoutError, InterruptedError) as error:
        return {"error": type(error).__name__}


def deadline(j, m, role, path, now):
    """Waiting for the first worker slot costs nothing. All descendants inherit the parent's clock."""
    with j.transaction() as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute(
            "SELECT 1 FROM messages WHERE ts=? AND state='queued'", (m.ts,)
        ).fetchone():
            return None
        db.execute(
            "INSERT OR IGNORE INTO collaboration_clocks VALUES(?,?,?)",
            (m.ts, role, now() + TASK_SECONDS[role]),
        )
        clocks = dict(
            db.execute("SELECT role,deadline FROM collaboration_clocks WHERE ts=?", (m.ts,))
        )
        return min(clocks[r] for r in path)


class Engine:
    def __init__(self, brain, post, credential, since, upload, *, now=time.time, handle=None):
        self.brain = brain
        self.j = brain.journal
        self.post = post
        self.credential = credential
        self.handle = handle
        self.since = since
        self.upload = upload
        self.now = now
        self.graphs = {}
        self.stops = {}
        self.busy = {}
        self.pool = ThreadPoolExecutor(max_workers=3, thread_name_prefix="ax-role")
        self.board = None

    def close(self):
        for event in self.stops.values():
            event.set()
        self.pool.shutdown(wait=True)
        if self.board:
            self.board.close()

    def available(self, role):
        return len(self.busy) < 3 and role not in self.busy

    def submit(self, role, ts, call, done):
        if not self.available(role):
            return False
        self.busy[role] = (ts, self.pool.submit(call), done)
        return True

    def collect(self, active):
        for role, (ts, future, done) in list(self.busy.items()):
            if not future.done():
                continue
            del self.busy[role]
            try:
                error = future.exception()
                if error is None and ts in active:
                    done(future.result())
            except BOARD_FAILURES as failure:
                error = failure
            if error is not None:
                if ts in active:
                    self.hold(active.pop(ts), error)
                else:
                    print(ts, type(error).__name__, file=sys.stderr, flush=True)

    def sender(self, m):
        return self.post if eligible(m, self.since) else None

    def hold(self, m, error):
        print(m.ts, "협업 보류", type(error).__name__, file=sys.stderr, flush=True)
        self.discard_broken_board(error)
        changed = self.j.hold(m, error)
        self.forget(m.ts)
        if not changed:
            return
        post = self.sender(m)
        if post:
            try:
                post("secretary", m, "협업 보류 · 작업 기록을 확인해 주세요.")
            except (RuntimeError, ValueError, OSError):
                print(m.ts, "보류 발송 확인 필요", file=sys.stderr, flush=True)

    def forget(self, ts):
        self.graphs.pop(ts, None)
        stopped = self.stops.pop(ts, None)
        if stopped:
            stopped.set()

    def cancel(self, m):
        self.forget(m.ts)
        self.ensure_board()
        self.board.cancel(m.ts)
        with self.j.transaction() as db:
            db.execute(
                "UPDATE messages SET state='cancelled' WHERE ts=? AND state='stopping'", (m.ts,)
            )

    def discard_broken_board(self, error):
        if isinstance(error, OSError) and self.board:
            self.board.close()
            self.board = None

    def ensure_board(self):
        if self.board is None:
            self.board = Board(self.j.folder)

    def graph(self, m, choice):
        if m.ts not in self.graphs:
            self.ensure_board()
            self.board.recover(m.ts)
            notices = Notices(self.j, m, choice.get("mode", "summary"), self.sender(m))
            self.graphs[m.ts] = Graph(self.board, m, choice, notices)
            self.stops[m.ts] = Event()
        return self.graphs[m.ts]

    def start(self, m, graph, key, role, data):
        if not self.available(role):
            return
        data["deadline"] = deadline(self.j, m, role, data.get("path", [role]), self.now)
        if data["deadline"] is None:
            return
        claim = graph.board.claim(m.ts, key)
        if claim is None:
            raise RuntimeError("Hermes claim rejected")
        call = partial(execute, self.brain, m, role, data, self.stops[m.ts], self.now)
        self.submit(role, m.ts, call, partial(graph.complete, key, claim))
        del graph.ready[key]

    def schedule(self, m, choice):
        results = None if m.ts in self.graphs else prepared(self.j, m)
        if results is None:
            graph = self.graph(m, choice)
            results = graph.advance()
        if results is not None:
            publish_results(self.j, m, choice, results, self.sender(m), self.upload)
            self.forget(m.ts)
            self.j.export()
            return
        primary = "research" if "research" in graph.roles else graph.roles[0]
        for key, (role, data) in list(graph.ready.items()):
            if choice["web"] and key in (primary, primary + "/resume"):
                data["topic"] = public_topic(self.j, m)
            self.start(m, graph, key, role, data)

    def standard(self, m, task):
        if self.handle is None:
            raise RuntimeError("missing standard job handler")

        role = {"design": "ux", "deep": "research"}.get(task[0], "secretary")
        call = partial(
            self.handle, self.brain, m, task, self.sender(m), self.credential, self.upload
        )

        def standard_job():
            call()
            self.j.export()

        self.submit(role, m.ts, standard_job, lambda _: None)

    def tick(self):
        items = pending(self.j)
        active = {m.ts: m for m, _, state in items if state == "queued"}
        for m, _, state in items:
            if state == "stopping":
                try:
                    self.cancel(m)
                except BOARD_FAILURES as error:
                    self.discard_broken_board(error)
                    print(
                        m.ts,
                        "중단 기록 확인 필요",
                        type(error).__name__,
                        file=sys.stderr,
                        flush=True,
                    )
        self.collect(active)
        for m, task, state in items:
            if m.ts not in active:
                continue
            try:
                if task[0] == "agent":
                    self.schedule(m, json.loads(task[1]))
                else:
                    self.standard(m, task)
            except BOARD_FAILURES as error:
                self.hold(m, error)
