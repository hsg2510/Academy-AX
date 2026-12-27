"""Expand a request from durable Hermes results, never from Slack bot messages."""

from ..kanban import Card
from ..worker import ROLES, without_heading

EXCHANGES = 15  # request and response each count as one message


def permitted(request, path, earlier):
    return (
        request.get("kind") in ("ask", "delegate")
        and request.get("target") in ROLES
        and request["target"] not in path
        and len(path) <= 3
        and len(earlier) < EXCHANGES
        and not any(
            row.get("target") == request["target"]
            and " ".join(row.get("text", "").split()) == " ".join(request["text"].split())
            for row in earlier
        )
    )


def label(role):
    return ROLES[role][0]


def evidence(role, kind, result):
    text = result.get("body") or "결과 없음 · 확인 필요"
    # Preserve appended corrections even when the original report is long.
    if len(text) > 6000:
        text = text[:3700] + "\n…\n" + text[-2200:]
    return {"role": role, "kind": kind, "text": text}


def final_results(original, summary, warnings):
    results = dict(original)
    synthesis = summary.get("body", "").strip()
    caution = "확인 필요 · " + " / ".join(dict.fromkeys(warnings)) if warnings else ""
    if (synthesis or caution) and any("body" in result for result in original.values()):
        previous = results.pop("secretary", {})
        parts = [previous.get("body"), synthesis, caution]
        results["secretary"] = dict(previous, body="\n\n".join(filter(None, parts)))
        if synthesis:
            results["secretary"].update(synthesis=synthesis, caution=caution)
    return results


class Graph:
    def __init__(self, board, m, choice, notices):
        self.board = board
        self.ts = m.ts
        self.roles = choice["roles"]
        self.mode = choice.get("mode", "summary")
        self.quick = choice.get("quick", False)
        self.team = choice.get("collaborate", len(self.roles) > 1)
        self.notices = notices
        self.cards = board.cards(m.ts)
        self.events = set()
        self.changed = True
        self.ready = {}
        self.finished = None
        self.warnings = []
        self.delegated = {}
        self.dialogue = {}
        self.initialize()

    def initialize(self):
        if not self.roles or any(role not in ROLES for role in self.roles):
            raise ValueError("empty or invalid assignment")
        for role in self.roles:
            if role not in self.cards:
                data = {
                    "kind": "work",
                    "path": [role],
                    "quick": self.quick,
                    "request": "",
                    "may_ask": not self.quick,
                }
                self.board.add(self.ts, role, role, data)
        if self.team:
            self.notices.emit(
                "assignment", "secretary", "**협업 배정** · " + " · ".join(map(label, self.roles))
            )

    def record(self, key, author, text):
        if key in self.events:
            return
        self.board.comment(self.ts, key, author, text)
        self.events.add(key)

    def event(self, key, author, title, body):
        self.record(key, author, title + " · " + body)
        self.notices.emit(key, author, without_heading(author, body), detail=True, title=title)

    def add(self, key, role, data, parents):
        if key not in self.cards:
            self.board.add(self.ts, key, role, data, tuple(parents))
            self.cards[key] = Card(role, data, "new", None)
            self.changed = True

    def turn(self, key, context):
        card = self.cards.get(key)
        if not card or card.status != "ready":
            return
        data = dict(card.data, mode=self.mode, context=context)
        if data["kind"] == "work":
            data["peers"] = [r for r in ROLES if r not in data["path"]] if not self.quick else []
        self.ready[key] = (card.role, data)

    def complete(self, key, run_id, result):
        if not self.board.finish(self.ts, key, run_id, result):
            raise RuntimeError("lost Hermes claim")
        self.changed = True

    def advance(self):
        while self.changed:
            self.changed = False
            self.ready = {}
            self.warnings = []
            self.cards = self.board.cards(self.ts)
            self.finished = self.plan()
        return self.finished

    def exchanges(self):
        return [c.data["exchange"] for c in self.cards.values() if c.data.get("exchange")]

    def resolve(self, key):
        card = self.cards[key]
        if not card.result:
            self.turn(key, [])
            return None
        if card.result.get("kind") not in ("ask", "delegate"):
            return key
        if not self.team:
            self.team = True
            self.notices.emit(
                "assignment",
                "secretary",
                "**협업 배정** · " + label(card.role) + " · " + label(card.result["target"]),
            )
        child = key + "/request"
        follow = key + "/resume"
        request = card.result
        if child not in self.cards and follow not in self.cards:
            if permitted(request, card.data["path"], self.exchanges()):
                self.handoff(key, child, request)
                return None
            self.add(follow, card.role, dict(card.data, may_ask=False, exchange=None), [key])
            return None
        context = []
        if child in self.cards:
            target = request["target"]
            title = "질문" if request["kind"] == "ask" else "위임"
            self.event(child, card.role, f"{title} → {label(target)}", request["text"])
            if follow not in self.cards:
                self.add(follow, card.role, dict(card.data, may_ask=False, exchange=None), [child])
            answer = self.resolve(child)
            if not answer:
                return None
            result = self.cards[answer].result
            reply = evidence(target, "reply", result)
            context = [{"role": card.role, "kind": request["kind"], "text": request["text"]}, reply]
            self.dialogue[key] = context
            if follow in self.cards:
                self.event(
                    follow,
                    target,
                    f"답변 → {label(card.role)}",
                    result.get("body") or reply["text"],
                )
            if request["kind"] == "delegate" and "body" in result:
                self.delegated[answer] = (target, result)
            if "error" in result:
                self.warnings.append(label(target) + " 답변 보류")
        else:
            self.warnings.append(label(card.role) + " 위임 제한")
        self.turn(follow, context)
        return follow if follow in self.cards and self.cards[follow].result else None

    def handoff(self, key, child, request):
        data = self.cards[key].data
        target = request["target"]
        path = data["path"] + [target]
        quick = request["kind"] == "ask"
        payload = {
            "kind": "work",
            "path": path,
            "quick": quick,
            "request": request["text"],
            "exchange": request,
            "may_ask": not quick and len(path) <= 3,
        }
        self.add(child, target, payload, [key])

    def plan(self):
        completed = {role: self.resolve(role) for role in self.roles}
        if not all(completed.values()):
            return None
        results = {role: self.cards[key].result for role, key in completed.items()}
        if not self.team:
            return results
        for key, (target, result) in sorted(self.delegated.items()):
            previous = results.get(target, {})
            if "body" not in previous:
                results[target] = result
                completed[target] = key
            else:
                body = previous["body"] + "\n\n위임 결과\n" + result["body"]
                delta = previous.get("patch") or result.get("patch", "")
                if (
                    previous.get("patch")
                    and result.get("patch")
                    and previous["patch"] != result["patch"]
                ):
                    body += (
                        "\n\n별도 검토가 필요한 추가 변경안\n```diff\n" + result["patch"] + "\n```"
                    )
                    self.warnings.append("독립 개발 사본의 추가 변경안 검토")
                results[target] = dict(previous, body=body, patch=delta)
        successful = [r for r in self.roles if "body" in results[r]]
        if not successful:
            return results
        if len(successful) >= 2 and not self.discuss(completed, results, successful):
            return None
        return self.summarize(completed, results)

    def discussion(self, key, role, kind, parents, context, request, **extra):
        self.add(key, role, dict(kind=kind, request=request, **extra), parents)
        self.turn(key, context)
        return self.cards[key].result if key in self.cards else None

    def discuss(self, completed, results, roles):
        pending = roles
        for number in range(1, 4):
            again = []
            waiting = False
            for role in pending:
                peer = roles[(roles.index(role) + 1) % len(roles)]
                status = self.review(number, role, peer, completed, results)
                if status is None:
                    waiting = True
                elif status:
                    again.append(role)
            if waiting:
                return False
            self.announce(number, pending)
            pending = again
            if not pending:
                return True
        for role in pending:
            self.warnings.append(label(role) + " 쟁점에 대한 사용자 판단 필요")
        return True

    def announce(self, number, pending):
        entries = []
        for role in pending:
            key = f"review/{number}/{role}"
            review = self.cards.get(key)
            if not review or not review.result:
                continue
            title = f"{number}차 검토 → {label(role)}"
            body = review.result.get("body") or "동료 검토 보류"
            self.record(key, review.role, title + " · " + body)
            entries.append((review.role, title, body))
            change = self.cards.get(key + "/revise")
            if change and change.result:
                reply = change.result.get("body") or "수정 보류"
                self.record(key + "/revise", role, "검토 반영 · " + reply)
                if self.mode in ("live", "meeting"):
                    entries.append((role, "검토 반영", reply))
        self.notices.reviews(number, entries)

    def review(self, number, role, peer, completed, results):
        key = f"review/{number}/{role}"
        if key not in self.cards and len(self.exchanges()) >= EXCHANGES:
            self.warnings.append(label(role) + " 추가 검토 한도 도달")
            return False
        text = evidence(role, "artifact", results[role])
        history = self.dialogue.get(role, [])
        feedback = self.discussion(
            key,
            peer,
            "review",
            [completed[role]],
            [text, *history],
            label(role) + " 결과 검토",
            exchange={"kind": "review"},
        )
        if not feedback:
            return None
        message = evidence(peer, "feedback", feedback)
        if "error" in feedback:
            self.warnings.append(label(role) + " 동료 검토 보류")
            return False
        if not feedback["revise"]:
            return False
        amendment = key + "/revise"
        update = self.discussion(
            amendment, role, "revise", [key], [text, *history, message], "피드백 반영"
        )
        if not update:
            return None
        if "error" in update:
            self.warnings.append(label(role) + " 수정 보류")
            return False
        results[role] = dict(
            results[role], body=results[role]["body"] + "\n\n검토 반영\n" + update["body"]
        )
        completed[role] = amendment
        return self.mode == "meeting"

    def summarize(self, completed, results):
        context = [evidence(role, "result", result) for role, result in results.items()]
        for role in self.roles:
            context.extend(self.dialogue.get(role, []))
        context.extend(
            evidence(c.role, "feedback", c.result)
            for c in self.cards.values()
            if c.data["kind"] == "review" and c.result
        )
        summary = self.discussion(
            "summary",
            "secretary",
            "summary",
            list(completed.values()),
            context,
            "결과 종합과 후속 제안 · " + " / ".join(self.warnings),
        )
        if not summary:
            return None
        if "error" in summary:
            self.warnings.append("비서 요약 보류")
        return final_results(results, summary, self.warnings)
