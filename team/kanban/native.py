"""Run only in the team's Hermes venv, with a fresh home and no model tools."""

import json
import os
import socket
import sqlite3
import sys
from contextlib import closing
from pathlib import Path

from hermes_cli import kanban_db as kb
from hermes_cli.kanban_db_connect import connect


def _encode(data):
    return json.dumps(data, ensure_ascii=False, allow_nan=False)


class Native:
    def __init__(self, db):
        self.db = db

    def _tasks(self, ts):
        # The file is channel-scoped. Each Slack request owns one dependency graph.
        return {t.title: t for t in kb.list_tasks(self.db, tenant=ts, include_archived=True)}

    def add(self, ts, key, role, data, parents):
        tasks = self._tasks(ts)
        if key in tasks:
            return
        if any(t.status == "archived" for t in tasks.values()):
            raise ValueError("cancelled request")
        kb.create_task(
            self.db,
            title=key,
            body=_encode(data),
            assignee=role,
            tenant=ts,
            workspace_kind="scratch",
            parents=[tasks[parent].id for parent in parents],
            idempotency_key=_encode([ts, key]),
        )

    def cards(self, ts):
        return {
            key: {
                "role": t.assignee,
                "status": t.status,
                "data": json.loads(t.body),
                "result": json.loads(t.result) if t.result else None,
            }
            for key, t in self._tasks(ts).items()
        }

    def claim(self, ts, key):
        task = self._tasks(ts)[key]
        claimed = kb.claim_task(self.db, task.id, expect_assignee=task.assignee, claimer="ax")
        return claimed.current_run_id if claimed else None

    def finish(self, ts, key, run_id, result):
        task = self._tasks(ts)[key]
        return kb.complete_task(
            self.db,
            task.id,
            result=_encode(result),
            summary=key,
            expected_run_id=run_id,
            fire_lifecycle_hook=False,
        )

    def recover(self, ts):
        for task in self._tasks(ts).values():
            if task.status == "running":
                kb.reclaim_task(self.db, task.id, reason="AX listener restarted")
        # complete_task commits the result and readiness in separate transactions.
        kb.recompute_ready(self.db)

    def cancel(self, ts):
        for task in self._tasks(ts).values():
            if task.status not in {"done", "archived"}:
                kb.archive_task(self.db, task.id)

    def comment(self, ts, key, author, text):
        if (author.strip(), text.strip()) not in self.comments(ts, key):
            kb.add_comment(self.db, self._tasks(ts)[key].id, author, text)

    def comments(self, ts, key):
        return [(c.author, c.body) for c in kb.list_comments(self.db, self._tasks(ts)[key].id)]


def serve(channel, board):
    methods = (
        board.cards,
        board.add,
        board.claim,
        board.finish,
        board.recover,
        board.cancel,
        board.comment,
        board.comments,
    )
    handlers = {fn.__name__: fn for fn in methods}
    channel.sendall(b"[null,null]\n")
    with channel.makefile("rb") as reader:
        for line in reader:
            try:
                method, args = json.loads(line)
                reply = _encode([None, handlers[method](*args)])
            except (
                sqlite3.Error,
                RuntimeError,
                TypeError,
                ValueError,
                LookupError,
                OSError,
            ) as error:
                reply = _encode([type(error).__name__, None])
            channel.sendall(reply.encode() + b"\n")


if __name__ == "__main__":
    os.umask(0o077)
    with (
        socket.socket(fileno=int(sys.argv[2])) as channel,
        closing(connect(Path(sys.argv[1]))) as connection,
    ):
        serve(channel, Native(connection))
