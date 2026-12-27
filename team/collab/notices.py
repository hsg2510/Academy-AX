"""Reserve each public event before posting. Never replay an uncertain Slack write."""

import sys

from ..sandbox.source import KEY
from ..worker import excerpt, without_heading


class Notices:
    def __init__(self, journal, m, mode, post):
        journal.context_scope(m)
        self.journal = journal
        self.message = m
        self.mode = mode
        self.post = post
        self.seen = set()

    def reviews(self, number, entries):
        """Combine each speaker's own review and their response to the other reviewer."""
        grouped = {}
        for role, title, body in entries:
            content = excerpt(without_heading(role, body))
            grouped.setdefault(role, []).append(f"**{title}**\n{content}")
        for role, parts in grouped.items():
            self.emit(f"round/{number}/{role}", role, "\n\n".join(parts))

    def emit(self, key, role, text, detail=False, title=""):
        if not self.post or self.mode == "silent" or key in self.seen:
            return
        if detail and self.mode not in ("live", "meeting"):
            return
        self.seen.add(key)
        ts = self.message.ts
        if KEY.search(text):
            text = "공개할 수 없는 내용은 생략했습니다."
        with self.journal.transaction() as db:
            if not db.execute(
                """INSERT OR IGNORE INTO collaboration_posts
                SELECT ts,?,?,'claimed' FROM messages WHERE ts=? AND state='queued'""",
                (key, role, ts),
            ).rowcount:
                return
        state = "posted"
        try:
            preview = excerpt(text, 2800 if key.startswith("round/") else 1200)
            self.post(role, self.message, f"**{title}**\n{preview}" if title else preview)
        except (OSError, RuntimeError, ValueError):
            print(ts, role, key, "협업 발송 확인 필요", file=sys.stderr, flush=True)
            state = "uncertain"
        with self.journal.transaction() as db:
            db.execute(
                "UPDATE collaboration_posts SET state=? WHERE ts=? AND event=?", (state, ts, key)
            )
