"""Channel-scoped, incrementally readable evidence for one role and Slack turn."""

import re

from team.inputs import REPO
from team.scope import linked
from team.wiki.timeline import active, event, latest_tasks, stamp
from team.worker import ROLES

from .pages import pack, read_page
from .ranking import rank

APPS = {
    "github": re.compile(
        "https://github[.]com/" + re.escape(REPO) + r"/(?:(?:issues|pull)/[0-9]+|commit/[a-fA-F0-9]+)"
    ),
    "figma": re.compile(r"https://www[.]figma[.]com/design/[A-Za-z0-9]{1,100}"),
}


def _registered(cache, s):
    if not APPS[s.kind].fullmatch(s.origin):
        return False
    stem = "github" if s.kind == "github" else "figma-" + s.origin.rsplit("/", 1)[1]
    snapshot = cache / "imports" / (stem + ".json")
    return snapshot.resolve() == snapshot and snapshot.is_file() and snapshot.stat().st_nlink == 1


def _effective(sources):
    events = sorted(filter(None, map(event, sources.values())), key=lambda row: stamp(row["ts"]))
    keep = {e["uid"] for table in (active(events), latest_tasks(events)) for e in table.values()}
    labels = {}
    for row in events:
        if row["uid"] in keep or row["label"] == "제안":
            labels[row["uid"]] = row["label"]
        else:
            sources.pop(row["uid"])
    return labels


def _query(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("검색어가 비었습니다")
    return text.strip()


class Context:
    def __init__(self, brain, message, role):
        brain.journal.context_scope(message)
        if not isinstance(role, str) or role not in ROLES:
            raise ValueError("역할 확인 필요")
        self.brain = brain
        self.message = message
        self.role = role
        self.before = stamp(message.ts)
        self._wiki_keys = set()

    def diagnostics(self):
        if self.role != "engineering" or not re.search("중단|오류|실패|보류|원인|로그", self.message.text):
            return []
        return self.brain.journal.thread_diagnostics(self.message)

    def _snapshot(self):
        sources = {}
        allow_wiki = True
        material = self.brain.collect()
        # A withdrawal after the request still revokes a previously issued key.
        withdrawn = self.brain.journal.withdrawn("99999999999.999999999")
        for s in material:
            if s.ts and stamp(s.ts) >= self.before:
                if stamp(s.ts) > self.before:
                    allow_wiki = False
                continue
            if s.kind == "draft":
                same = self.message.thread and self.message.thread == s.thread
                if s.ts in withdrawn or not (same or self.role == s.role):
                    continue
            if s.kind in APPS and not _registered(self.brain.cache, s):
                allow_wiki = False
                continue
            sources[s.key] = s
        return sources, _effective(sources), allow_wiki

    def _indexed(self, query, sources, allow_wiki):
        approved = [s for s in sources.values() if s.kind == "approved"]
        try:
            hits = self.brain.engine.query(
                query,
                model=None,
                limit=16,
                before=self.message.ts,
                approved_keys={s.key for s in approved},
                approved_sources=approved,
            )
            if allow_wiki:
                wiki = {s.key: s for s in hits if s.kind == "wiki"}
                if wiki:
                    for page in self.brain.wiki.pages():
                        if page.key in wiki and wiki[page.key].text in page.text:
                            sources[page.key] = page
                            self._wiki_keys.add(page.key)
            return hits
        except (OSError, ValueError, KeyError, TypeError, RuntimeError, AttributeError):
            # The local full-text fallback is independent of disposable indexes.
            return []

    def initial(self):
        sources, labels, wiki = self._snapshot()
        m = self.message
        text = re.sub(r"<(?:@|https?://)[^>]+>", " ", m.text).strip()
        replies = [
            s for s in sources.values() if s.kind == "slack" and m.thread and s.thread == m.thread
        ]
        ancestor = replies[0].text[:500] if replies else ""
        query = f"{text[:1200]} {ancestor} {self.role} {ROLES[self.role][0]}"
        hits = self._indexed(query, sources, wiki)
        choices = rank(sources, labels, text, hits, m.thread, self.role)
        complex_task = re.search("조사|비교|분석|구현|설계|리서치|검토|보고서", text)
        budget = 18000 + min(10000, len(text) * 50) + 6000 * bool(replies)
        if complex_task:
            budget += 10000
        links = linked(self.brain.journal, m)
        pinned = [(s, 0) for s in sources.values() if s.kind == "slack" and s.ts in links]
        if pinned:
            keys = {s.key for s, _ in pinned}
            choices = pinned + [(s, i) for s, i in choices if s.key not in keys]
        return pack(choices, labels, min(budget, 40000), len(pinned))

    def search(self, query):
        text = _query(query)
        sources, labels, wiki = self._snapshot()
        hits = self._indexed(text, sources, wiki)
        return pack(rank(sources, labels, text, hits), labels, 12000)

    def read(self, key, offset=0):
        if not isinstance(key, str):
            raise ValueError("근거 ID 확인 필요")
        sources, labels, wiki = self._snapshot()
        if wiki and key in self._wiki_keys:
            sources.update({s.key: s for s in self.brain.wiki.pages() if s.key == key})
        if key not in sources:
            raise ValueError("허용된 근거를 찾을 수 없습니다")
        return read_page(sources[key], labels, offset)

    def app(self, name, query):
        if not isinstance(name, str) or name not in APPS:
            raise ValueError("허용되지 않은 앱")
        sources, labels, _ = self._snapshot()
        scoped = {k: s for k, s in sources.items() if s.kind == name}
        return pack(rank(scoped, labels, _query(query), []), labels, 12000)
