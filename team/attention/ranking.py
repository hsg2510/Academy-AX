"""Combine ranked passages and live originals, including unindexed thread turns."""

import re

from team.wiki.timeline import stamp


def _terms(query):
    words = re.findall(r"[\w-]+", query.lower())[:24]
    terms = [re.sub(r"(?<=..)(에서|으로|은|는|이|가|을|를|의)$", "", w) for w in words]
    return sorted(set([query.lower(), *terms]), key=len, reverse=True)


def _signals(s, thread, role, label):
    if not role:
        return 0
    if label and label != "제안":
        return 35 if role == "secretary" else 26
    if s.kind in ("draft", "slack") and thread and s.thread == thread:
        return 30 if s.ts == thread else 24
    if s.origin == "project.md":
        return 25
    if s.kind == "draft":
        return 10
    if s.kind == "slack":
        return 9
    if s.kind == "approved":
        return 13
    if (role, s.kind) in {("engineering", "github"), ("ux", "figma"), ("research", "research")}:
        return 7
    return 0


def _priority(sources, labels, thread):
    """Reserve the newest example per context even in a busy, repetitive thread."""
    newest = {}
    for key, s in sources.items():
        if s.origin == "project.md":
            newest["project"] = s
            continue
        if s.kind not in ("slack", "draft", "approved"):
            continue
        group = labels.get(key) or s.kind
        if thread and s.thread == thread and group in ("slack", "draft"):
            group += "-root" if s.ts == thread else "-reply"
        if group not in newest or stamp(s.ts) > stamp(newest[group].ts):
            newest[group] = s
    return {s.key for s in newest.values()}


def rank(sources, labels, query, hits, thread="", role=""):
    indexed = {}
    for i, hit in enumerate(hits):
        original = sources.get(hit.key)
        if original and hit.text in original.text:
            indexed.setdefault(hit.key, (18 - i, original.text.find(hit.text)))
    terms = _terms(query) if query else []
    priority = _priority(sources, labels, thread) if role else set()
    ranked = []
    for key, s in sources.items():
        score, anchor = indexed.get(key, (0, 0))
        lower = s.text.lower()
        matches = [lower.find(t) for t in terms if t in lower]
        if matches:
            anchor = matches[0]
            score += 20 + len(matches)
        if any(t in s.title.lower() or t in s.origin.lower() for t in terms):
            score += 16
        score += _signals(s, thread, role, labels.get(key))
        if key in priority:
            score += 120
        if score:
            ranked.append((score, stamp(s.ts or "0"), s, anchor))
    ranked.sort(key=lambda row: row[:2], reverse=True)
    return [(s, anchor) for _, _, s, anchor in ranked]
