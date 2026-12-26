"""Bounded, local query expansion. Aliases help retrieval but are never supplied as facts."""

import json
import re
import unicodedata

DEFAULT = [
    ["학원 원장", "공부방 원장", "고객", "교습소 운영자", "academy owner"],
    ["레벨테스트", "레벨 테스트", "학습 진단", "진단평가", "diagnostic assessment", "placement test"],
    ["고객 문제", "불편", "반복 업무", "pain point", "pain points"],
    ["오답노트", "오답 관리", "틀린 문제", "mistake log"],
    ["상담지", "상담 결과지", "학부모 리포트", "progress report"],
    ["최소 기능 제품", "MVP", "minimum viable product"],
]


def _read(path):
    try:
        if path.is_symlink() or not path.is_file() or path.stat().st_size > 65536:
            return DEFAULT
        rows = json.loads(path.read_text(encoding="utf8"))
    except (ValueError, OSError, RecursionError):
        return DEFAULT
    if not isinstance(rows, list) or len(rows) > 256:
        return DEFAULT
    if any(
        not isinstance(row, list)
        or not 2 <= len(row) <= 20
        or not all(isinstance(v, str) and v.strip() and len(v) <= 80 for v in row)
        for row in rows
    ):
        return DEFAULT
    return rows


def _normalize(text):
    return " ".join(unicodedata.normalize("NFC", text).casefold().split())


def expand(path, question):
    query = _normalize(question)
    aliases = {}
    for row in _read(path):
        group = list(map(_normalize, row))
        if any(re.search(r"(?<![a-z0-9])" + re.escape(v) + r"(?![a-z0-9])", query) for v in group):
            for v in group:
                if v not in query:
                    aliases[v] = True
            if len(aliases) >= 12:
                break
    return list(aliases)[:12]


def ranking(records, aliases):
    if not aliases:
        return []
    scores = {}
    for k, r in records.items():
        body = _normalize(r["text"])
        n = sum(alias in body for alias in aliases)
        if n:
            scores[k] = n
    return sorted(scores, key=scores.get, reverse=True)[:24]
