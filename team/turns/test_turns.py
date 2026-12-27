"""AX-COLLAB isolated worker tests, including the real AX plugin handlers."""

import json
from dataclasses import replace
from unittest.mock import patch

from ..budget import budget
from ..test_hermes import isolated_workflow
from ..test_team import Listener, M
from . import perform


def work(**options):
    return dict(kind="work", mode="live", **options)


def answer(**fields):
    return json.dumps(fields, ensure_ascii=False)


class Turns(Listener):
    def setUp(self):
        super().setUp()
        isolated_workflow(self)

    def test_handoff_then_resume(self):
        """AX-COLLAB-02 Yield before tools, then consume the actual peer reply."""
        initial = work(may_ask=True, peers=["engineering"])
        for kind in ("ask", "delegate"):
            result = {"kind": kind, "target": "engineering", "text": "업로드 용량을 확인해 주세요."}
            self.b.model.return_value = answer(**result)
            self.assertEqual(perform(self.b, M, "ux", initial), result)
        self.assertEqual(self.b.model.call_count, 2)
        self.b.model.side_effect = [
            answer(action="search", query="용량"),
            answer(action="finish", answer="용량 표시"),
            "허용 용량을 표시합니다.",
        ]
        reply = {"role": "engineering", "kind": "reply", "text": "허용 용량은 10MB", "junk": "leak"}
        final = perform(self.b, M, "ux", work(context=[reply], request="화면 보완"))
        self.assertEqual(final["actions"], ("search",))
        self.assertEqual(final["body"], "허용 용량을 표시합니다.")
        prompt = self.b.model.call_args.args[1]
        self.assertIn(M.source, prompt)
        self.assertIn("허용 용량은 10MB", prompt)
        self.assertIn("화면 보완", prompt)
        self.assertNotIn("leak", prompt)

    def test_no_bypass(self):
        """AX-COLLAB-02 The original delegate tool must never bypass the scheduler."""
        self.b.model.side_effect = [
            answer(kind="work"),
            answer(action="delegate", role="engineering", query="secret"),
            answer(action="finish", answer="추가 확인 필요"),
            "확인 필요",
        ]
        result = perform(self.b, M, "ux", work(may_ask=True, peers=["engineering"]))
        self.assertEqual(result["body"], "확인 필요")
        self.assertIn("추가 위임은 허용되지 않습니다", self.b.model.call_args.args[1])
        self.assertEqual({call.args[0] for call in self.b.model.call_args_list}, {"ux"})

    def test_bad_handoff(self):
        """AX-COLLAB-02 Self, ancestors, unknowns, invented fields and secrets are refused."""
        for target in ["ux", "research", "unknown", ["engineering"]]:
            self.b.model.return_value = answer(kind="ask", target=target, text="question")
            self.assertIn(
                "error", perform(self.b, M, "ux", work(may_ask=True, peers=["engineering"]))
            )
        for fields in ({"text": "hi", "user": M.user}, {"text": "xoxb-" + "x" * 24}, {"text": ""}):
            self.b.model.return_value = answer(kind="delegate", target="engineering", **fields)
            self.assertIn(
                "error", perform(self.b, M, "ux", work(may_ask=True, peers=["engineering"]))
            )

    def test_scope(self):
        """AX-COLLAB-02 The user and public search scope cannot come from the handoff."""
        m = replace(M, text="외부 검색 금지")
        self.b.model.return_value = answer(action="web")
        with (
            patch("team.inquiry.run") as web,
            patch("team.providers._enabled", return_value=False) as bound,
        ):
            result = perform(self.b, m, "research", work(request="공개 검색해", topic=""))
            self.assertIn("error", result)
            self.assertIs(bound.call_args.args[0], m)
            web.assert_not_called()
        self.b.model.reset_mock()
        bad = replace(M, team="T999")
        self.assertIn("error", perform(self.b, bad, "ux", work(may_ask=True, peers=["product"])))
        self.b.model.assert_not_called()

    def test_preserve_research_diagnostic(self):
        from ..inquiry import ResearchError

        self.b.model.return_value = answer(action="web")
        with patch("team.inquiry.run", side_effect=ResearchError("WebTimeout")):
            failure = perform(self.b, M, "research", work(topic=M.text))
        self.assertEqual(failure["error"], "WebTimeout")

    def test_review_and_revise(self):
        """AX-COLLAB-04 Review of another role's output and scoped correction."""
        context = [{"role": "ux", "kind": "work", "text": "최대 200장 동시 업로드"}]
        feedback = {"body": "제한을 10장으로 조정", "revise": True}
        self.b.model.return_value = answer(**feedback)
        turn = {"kind": "review", "context": context, "request": "구현 가능성 확인"}
        self.assertEqual(perform(self.b, M, "engineering", turn), feedback)
        self.assertIn("최대 200장", self.b.model.call_args.args[1])
        for invalid in ("false", 1, None):
            self.b.model.return_value = answer(body="X", revise=invalid)
            self.assertIn("error", perform(self.b, M, "engineering", turn))
        context.append({"role": "engineering", "kind": "review", "text": feedback["body"]})
        self.b.model.return_value = "한 번에 10장까지 올린다."
        revised = perform(self.b, M, "ux", {"kind": "revise", "context": context})
        self.assertIn("10장", revised["body"])
        self.assertIn(feedback["body"], self.b.model.call_args.args[1])

    def test_synthesis_is_only_a_proposal(self):
        """AX-COLLAB-06 Secretary suggests the next owner, never executes a model action."""
        summary = {
            "kind": "summary",
            "context": [{"role": "ux", "kind": "work", "text": "접근성 미확인"}],
        }
        self.b.model.return_value = "후속 제안 · UX가 화면 낭독기를 점검합니다."
        self.assertIn("후속 제안", perform(self.b, M, "secretary", summary)["body"])
        self.assertIn("접근성 미확인", self.b.model.call_args.args[1])
        self.assertIn("error", perform(self.b, M, "ux", summary))
        self.b.model.assert_called_once()

    def test_blocked(self):
        """AX-COLLAB-01 No raw diagnostics and no model after expiry."""
        self.b.model.side_effect = RuntimeError("secret diagnostic")
        failure = perform(self.b, M, "ux", work(quick=True))
        self.assertEqual(failure["error"], "RuntimeError")
        self.assertNotIn("secret diagnostic", str(failure))
        self.b.model.reset_mock()
        with self.assertRaises(TimeoutError), budget(0):
            self.assertEqual(perform(self.b, M, "ux", work(quick=True))["error"], "TimeoutError")
        self.b.model.assert_not_called()
