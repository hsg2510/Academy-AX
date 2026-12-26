"""Offline smoke test using real QMD and the local E5 model on synthetic notes."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from time import monotonic

from team.knowledge import Source

from . import Search, fuse

NOTES = [
    Source(
        "pain",
        "doc",
        "고객 문제",
        "학원 원장이 혼자 숙제를 채점하고 학생 질문에 답하느라 지쳐요",
        "one.md",
    ),
    Source("test", "doc", "기초 시험", "영어 레벨테스트를 응시해요", "four.md"),
    Source("book", "doc", "도서관", "소설책 반납은 도서관 사서에게 맡겨요", "two.md"),
    Source("code", "doc", "TEST-500", "원격 배포의 오류 코드를 진단한다", "three.md"),
]
CASES = [
    ("TEST-500", "code"),
    ("struggling to grade homework", "pain"),
    ("returning a novel", "book"),
    ("deployment error", "code"),
    ("고객의 Pain Point는?", "pain"),
    ("학습 진단", "test"),
]


def metrics(ranks, k):
    return {
        f"hit@{k}": sum(0 < r <= k for r in ranks) / len(ranks),
        "mrr": sum(1 / r for r in ranks if r) / len(ranks),
    }


def run(root: Path):
    engine = Search(root)
    stats = engine.index(NOTES)
    if not stats["qmd"] or stats["vectors"] != len(NOTES):
        raise RuntimeError(f"Local dependencies unavailable {stats}")
    records, ready = engine._read()
    evaluation = {name: [] for name in ("lexical", "semantic", "fused", "expanded")}
    for query, expected in CASES:
        start = monotonic()
        lexical, semantic = engine._rankings(records, ready, query)
        results = {}
        for name, keys in [
            ("lexical", lexical),
            ("semantic", semantic),
            ("fused", fuse(lexical, semantic)),
        ]:
            results[name] = [records[key]["data"]["key"] for key in keys]
        results["expanded"] = [s.key for s in engine.query(query)]
        for name, order in results.items():
            evaluation[name].append(order.index(expected) + 1 if expected in order else 0)
        print(
            json.dumps(
                dict(query=query, expected=expected, ms=round((monotonic() - start) * 1000), **results),
                ensure_ascii=False,
            )
        )
    scores = {name: {**metrics(ranks, 1), **metrics(ranks, 3)} for name, ranks in evaluation.items()}
    print(json.dumps(scores))
    if scores["expanded"]["hit@3"] < 1:
        raise RuntimeError("Missing expected top-3 evidence")
    engine.index(NOTES[1:])
    if any(hit.key == "pain" for hit in engine.query("학원")):
        raise RuntimeError("Deleted material resurfaced")


def large_batch():
    from .adapters import embed

    vectors = embed(["passage: " + ("제안 " * 170)] * 110 + ["passage: " + "물리 시험 " * 950])
    if len(vectors) != 111 or any(len(vec) != 384 for vec in vectors):
        raise RuntimeError("Large batch failed")
    print("Large batch and long text passed")


if __name__ == "__main__":
    with TemporaryDirectory() as tmp:
        run(Path(tmp))
    large_batch()
