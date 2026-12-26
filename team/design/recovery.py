"""Local operator only. Prepare a failed UX job, inspect it, then claim delivery once."""

import json

from ..ledger import Ledger
from ..worker import section
from .design import _prepare, _publish
from .history import History
from .intent import intent


def prepare(brain, m, ids, prepared):
    j = brain.journal
    op = intent(m, ids)
    if not op:
        return False
    with j.transaction() as db:
        row = db.execute(
            """SELECT m.ts,thread,author,body,source,arg,results FROM messages m
             JOIN jobs USING(ts) JOIN runs USING(ts)
             WHERE m.ts=? AND state='done' AND draft='' AND kind='agent' AND delivery='posted'
             AND NOT EXISTS(SELECT 1 FROM products p WHERE p.ts=m.ts)""",
            (m.ts,),
        ).fetchone()
    if not row or j.message(row) != m or json.loads(row["arg"])["roles"] != ["ux"]:
        return False
    old = json.loads(row["results"])
    if set(old) != {"ux"} or not old["ux"].get("error"):
        return False
    history = History(j)
    if not history.claim(m):
        return False
    body, paths, ok = _prepare(brain, m, op, history, prepared)
    if not ok:
        raise ValueError(body)
    result = dict(ux=dict(body=body, previous_error=old["ux"]["error"], preview=bool(paths)))
    with j.transaction() as db:
        if not db.execute(
            "UPDATE runs SET results=?,delivery='ux_prepared' WHERE ts=? AND delivery='posted' AND results=?",
            (json.dumps(result, ensure_ascii=False), m.ts, row["results"]),
        ).rowcount:
            raise RuntimeError("delivery state changed")
    return True


def publish(j, m, post, upload):
    history = History(j)
    j.context_scope(m)
    product = Ledger(j).get(m.ts)
    with j.transaction() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            """SELECT m.ts,m.thread,author,body,source,results FROM messages m JOIN runs USING(ts)
               JOIN designs USING(ts) WHERE m.ts=? AND state='done' AND runs.delivery='ux_prepared'
               AND designs.phase='verified' AND designs.delivery IS NULL""",
            (m.ts,),
        ).fetchone()
        if not row or j.message(row) != m:
            return False
        data = json.loads(row["results"])["ux"]
        body = data["body"]
        if product["body"] != body or product["role"] != "ux":
            raise ValueError("delivery changed")
        db.execute("UPDATE runs SET delivery='claimed' WHERE ts=?", (m.ts,))
        db.execute("UPDATE messages SET draft=? WHERE ts=?", (section("ux", body, m.source), m.ts))
    key = product["id"]
    paths = [j.folder / "outputs" / key / ("AX-" + key + ".png")] if data["preview"] else []
    state = _publish(history, m, body, paths, post, upload)
    with j.transaction() as db:
        db.execute("UPDATE runs SET delivery=? WHERE ts=?", (state, m.ts))
    j.export()
    return state
