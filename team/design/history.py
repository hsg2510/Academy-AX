"""Claim before external effects. Only verified rows advance a thread's design."""

import json


class History:
    def __init__(self, journal):
        self.j = journal
        with journal.transaction() as db:
            db.execute("""CREATE TABLE IF NOT EXISTS designs(
              ts TEXT PRIMARY KEY, thread TEXT, phase TEXT, file TEXT, version INTEGER,
              node TEXT, data TEXT, error TEXT, delivery TEXT)""")

    def claim(self, m):
        self.j.context_scope(m)
        with self.j.transaction() as db:
            return (
                db.execute(
                    "INSERT OR IGNORE INTO designs(ts,thread,phase) VALUES(?,?,'planning')",
                    (m.ts, m.thread),
                ).rowcount
                == 1
            )

    def previous(self, m, op):
        with self.j.transaction() as db:
            item = db.execute(
                "SELECT file,version,data FROM designs WHERE thread=? AND phase='verified' ORDER BY version DESC LIMIT 1",
                (m.thread,),
            ).fetchone()
        if not item and op == "edit":
            raise ValueError("no managed frame")
        if item and op == "create":
            raise ValueError("thread already has a design")
        if item:
            return item["version"] + 1, json.loads(item["data"]), item["file"]
        return 1, None, None

    def stage(self, m, phase, **fields):
        if not set(fields) <= {"file", "version", "node", "data", "error", "delivery"}:
            raise ValueError("invalid design metadata")
        assignments = ["phase=?"] + [key + "=?" for key in fields]
        with self.j.transaction() as db:
            db.execute(
                "UPDATE designs SET " + ",".join(assignments) + " WHERE ts=?",
                (phase, *fields.values(), m.ts),
            )

    def delivery(self, m, state):
        with self.j.transaction() as db:
            db.execute("UPDATE designs SET delivery=? WHERE ts=?", (state, m.ts))

    def recent(self):
        with self.j.transaction() as db:
            return [
                dict(r)
                for r in db.execute(
                    "SELECT ts,phase,version,node,error,delivery FROM designs ORDER BY ts DESC LIMIT 10"
                )
            ]
