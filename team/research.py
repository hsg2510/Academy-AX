"""Public topics are entered locally. No Slack context is shared with search."""

import json
from urllib.request import Request, urlopen

from .worker import POLICY


def brave(query: str, token: str):
    if not token or not query.strip():
        raise ValueError("check public query and BRAVE_API_KEY")
    request = Request(
        "https://api.search.brave.com/res/v1/llm/context",
        json.dumps(dict(q=query)).encode(),
        headers={"X-Subscription-Token": token, "Content-Type": "application/json"},
    )
    with urlopen(request, timeout=30) as response:
        data = json.loads(response.read(3000000))
    return data["grounding"]["generic"]


def evidence(queries, search):
    return [(row["url"], " ".join(row["snippets"])) for query in queries for row in search(query)]


def report(queries, search, model):
    sources = evidence(queries, search)
    data = json.dumps(dict(questions=queries, sources=dict(enumerate(sources, 1))), ensure_ascii=False)
    guide = POLICY + " 검색 발췌의 근거와 한계를 비교하고 출처를 표시하라."
    first = model("research", guide + " 합의점, 상충점과 한계를 분석하라.\n" + data)
    review = (
        guide + " 초안을 원문 발췌와 대조하고 오류를 고쳐 근거와 미확인 사항을 분리한 최종안을 작성하라."
    )
    answer = model("research", review + "\n" + data + "\n초안:\n" + first)
    links = [f"[{i}] <{url}>" for i, (url, _) in enumerate(sources, 1)]
    return "\n\n".join(["# 공개 조사 · 검토 전", *queries, answer, "## 근거", *links])
