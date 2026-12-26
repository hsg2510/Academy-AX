"""Channel-local immutable deliverables. Reviews commit against a specific version."""

import hashlib
import re
import time

from .inputs import source
from .journal.evidence import _quote
from .vault import write
from .wiki.notes import plain
from .wiki.timeline import summary, task_summary

TRANSITIONS = {
    "검토": ({"Draft"}, "Reviewed"),
    "승인": ({"Reviewed"}, "Accepted"),
    "반려": ({"Draft", "Reviewed"}, "Rejected"),
    "대체": ({"Accepted"}, "Superseded"),
}


class Ledger:
    def __init__(self, journal):
        self.j = journal

    def list_reviews(self):
        with self.j.transaction() as db:
            return [
                dict(row)
                for row in db.execute("SELECT id,role,state,origin FROM products ORDER BY ts DESC")
            ]

    def pending(self):
        with self.j.transaction() as db:
            row = db.execute("""SELECT m.ts,thread,author,body,source,kind,arg FROM messages m
                JOIN jobs USING(ts) WHERE m.state='queued' ORDER BY m.ts LIMIT 1""").fetchone()
            return (self.j.message(row), tuple(row[5:])) if row else None

    def create(self, m, role, body):
        self.j.context_scope(m)
        if not body.strip():
            raise ValueError("empty result")
        origin = m.source if m.user != "local" else "local/" + m.ts
        key = hashlib.sha256((origin + "\0" + body).encode()).hexdigest()[:12]
        with self.j.transaction() as db:
            db.execute(
                "INSERT OR IGNORE INTO products VALUES(?,?,?,?,?,'Draft')",
                (key, m.ts, role, origin, body),
            )
            return db.execute("SELECT id FROM products WHERE ts=?", (m.ts,)).fetchone()[0]

    def get(self, ts):
        with self.j.transaction() as db:
            return db.execute("SELECT * FROM products WHERE ts=?", (ts,)).fetchone()

    def transition(self, m, key, action):
        self.j.context_scope(m)
        allowed, state = TRANSITIONS[action]
        with self.j.transaction() as db:
            db.execute("BEGIN IMMEDIATE")
            done = db.execute("SELECT * FROM reviews WHERE ts=?", (m.ts,)).fetchone()
            if done and (done["id"], done["state"]) == (key, state):
                return state
            r = db.execute(
                """SELECT state,coalesce((SELECT max(ts) FROM reviews WHERE id=?),ts)
                FROM products WHERE id=?""",
                (key, key),
            ).fetchone()
            if not r or r[0] not in allowed or r[1] >= m.ts or done:
                raise ValueError("invalid review")
            db.execute("INSERT INTO reviews VALUES(?,?,?,?,?)", (m.ts, key, state, m.user, m.source))
            db.execute("UPDATE products SET state=? WHERE id=?", (state, key))
        return state

    def active(self, at=""):
        with self.j.transaction() as db:
            rows = db.execute(
                """SELECT p.*, r.ts AS approved FROM products p JOIN reviews r ON p.id=r.id
                WHERE r.ts=(SELECT MAX(ts) FROM reviews WHERE id=p.id AND CAST(ts AS REAL)<=?)
                AND r.state='Accepted' ORDER BY r.ts DESC""",
                (float(at or "inf"),),
            ).fetchall()
        return [
            source("approved", f"승인 {r['id']} · {r['role']}", r["body"], r["origin"], ts=r["approved"])
            for r in rows
        ]

    def project(self, records, sources, events=()):
        v = self.j.folder / "Brain"
        with self.j.transaction() as db:
            db.execute("BEGIN")
            products = db.execute("SELECT * FROM products ORDER BY ts DESC").fetchall()
            reviews = db.execute("SELECT * FROM reviews ORDER BY ts").fetchall()
        lines = [
            "# 팀 브리핑",
            "[[Map|지식 지도]] · [[project|프로젝트 개요]]",
            "## 명시적 결정",
            summary(events),
            "## 업무",
            task_summary(events, ""),
            "## 검토와 승인 이력",
        ]
        stale = []
        for r in products:
            key = r["id"]
            history = [
                f"- {a['state']} · {a['actor']} · {a['origin']}" for a in reviews if a["id"] == key
            ]
            name = f"Reviews/{key}"
            preview = plain(r["body"], 85) if r["state"] == "Accepted" else ""
            lines.append(f"- [[{name}|{key} · {r['role']}]] · {r['state']} {preview}")
            write(
                v / (name + ".md"),
                "\n\n".join([f"# {key} · {r['state']}", r["origin"], *history, _quote(r["body"])]),
            )
            if r["state"] == "Accepted" and time.time() - float(r["ts"]) > 90 * 86400:
                stale.append(key)
        questions = {}
        recent = []
        for ts, _, _, body, origin, _ in reversed(records):
            match = re.match(r"^\[(질문|해결)\]\s*([^|]+)\|(.+)", body, re.S)
            if match:
                k = match[2].strip()
                if match[1] == "해결":
                    questions.pop(k, None)
                else:
                    questions[k] = f"- {plain(body)} · {origin}"
            elif not body.startswith("["):
                recent.append(f"- {plain(body, 125)} · {origin}")
        lines.extend(
            [
                "## 열린 질문",
                *questions.values(),
                "## 최근 논의 · 미확정",
                *recent[-5:][::-1],
                "## 재검토 후보 · 작성 90일 경과",
                *stale,
                "## 변경 영향 후보 · 키워드 일치",
            ]
        )
        for e in [e for e in events if e["label"] == "결정"][-6:]:
            terms = set(re.findall(r"[가-힣A-Za-z0-9]{2,}", e["text"]))
            related = [
                plain(s.title, 90)
                for s in sources
                if s.kind in ("document", "approved", "github", "figma", "external")
                and any(t in s.text for t in terms)
            ]
            lines.append(f"- {e['text']} → {', '.join(related[:6]) or '관련 문서 확인 필요'}")
        write(v / "Briefing.md", "\n\n".join(lines) + "\n")
