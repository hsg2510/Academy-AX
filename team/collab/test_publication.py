"""Actual Slack regressions from the four-role homework submission exercise."""

from unittest.mock import Mock

from ..jobs import publish_results
from ..ledger import Ledger
from ..test_team import Listener, M
from ..work import enqueue
from ..worker import responses, section
from .graph import final_results
from .notices import Notices


class Thread(Listener):
    def setUp(self):
        super().setUp()
        self.j.receive(M)
        enqueue(self.j, M, ("agent", "{}"))

    def test_complete_sentence(self):
        notice = Notices(self.j, M, "live", self.post)
        body = "응답을 기다립니다. " + "한 번만 저장합니다. " * 70 + "마지막 문장입니다."
        notice.emit("review", "engineering", body)
        self.assertEqual(self.post.call_args.args[2], body)
        long_link = "[제출 안내](https://example.org/" + "x" * 2000 + ")"
        notice.emit("reply", "ux", "앞 문장입니다. " + long_link + " 뒤 문장입니다.")
        preview = self.post.call_args.args[2]
        self.assertIn("앞 문장입니다.", preview)
        self.assertNotIn("[제출", preview)
        self.assertIn("생략", preview)
        notice.emit("long", "product", "가" * 2000)
        self.assertNotIn("가" * 30, self.post.call_args.args[2])
        self.assertIn("생략", self.post.call_args.args[2])

    def test_same_role_prefix_only(self):
        for raw in (
            "[기획 · 검토안] 본문",
            "> [기획 · 검토안] [기획 · 제안] 본문",
            "**[기획 · 검토안]**\n본문",
        ):
            self.assertEqual(section("product", raw, M.source), f"[기획 · 검토안] 본문\n{M.source}")
        self.assertEqual(
            section("engineering", "[개발·QA · 제안] 조건", M.source),
            f"[개발·QA · 검토안] 조건\n{M.source}",
        )
        text = section("product", "[기획 · 검토안] 실제 내용\n\n[UX · 검토안] 인용", M.source)
        self.assertIn("[UX · 검토안] 인용", text)
        self.assertEqual([r for r, _ in responses(text)], ["product"])

    def test_one_final_with_review_and_failures(self):
        results = final_results(
            {"product": {"body": "실제 기획 원문"}, "ux": {"error": "TimeoutError"}},
            {"body": f"[비서 · 검토안] 요점 | [원 요청]({M.source})"},
            [],
        )
        publish_results(self.j, M, {"formats": []}, results, self.post, Mock())
        saved = Ledger(self.j).get(M.ts)
        self.assertIn("실제 기획 원문", saved["body"])
        self.post.assert_called_once()
        role, origin, body = self.post.call_args.args
        self.assertEqual((role, origin), ("secretary", M))
        self.assertNotIn("[비서 · 검토안]", body)
        self.assertIn("요점", body)
        self.assertNotIn("요점 |", body)
        self.assertIn("UX", body)
        self.assertIn("보류", body)
        self.assertEqual(body.count(saved["id"]), 1)
        self.assertEqual(body.count(M.source), 1)
        publish_results(self.j, M, {"formats": []}, results, self.post, Mock())
        self.post.assert_called_once()

    def test_summary_failed(self):
        results = final_results(
            {"product": {"body": "기획 결과"}}, {"error": "TimeoutError"}, ["비서 요약 보류"]
        )
        publish_results(self.j, M, {"formats": []}, results, self.post, Mock())
        received = " ".join(call.args[2] for call in self.post.call_args_list)
        self.assertIn("기획 결과", received)
        self.assertIn("요약 보류", received)

    def test_summary_keeps_holds(self):
        original = {
            "product": {"body": "원문"},
            "secretary": {"error": "TimeoutError", "actions": ["read"]},
        }
        results = final_results(original, {"body": "결론입니다. " + "가" * 3400}, ["UX 수정 보류"])
        publish_results(self.j, M, {"formats": []}, results, self.post, Mock())
        sent = self.post.call_args.args[2]
        self.assertIn("UX 수정 보류", sent)
        self.assertIn("비서", sent)
        self.assertEqual(results["secretary"]["actions"], ["read"])

    def test_answer_keeps_recipient(self):
        from .graph import Graph

        board = Mock()
        board.cards.return_value = {}
        graph = Graph(board, M, {"roles": ["ux"]}, Notices(self.j, M, "live", self.post))
        graph.event("answer", "ux", "답변 → 기획", "가" * 1400)
        self.assertIn("답변 → 기획", self.post.call_args.args[2])
        self.assertIn("생략", self.post.call_args.args[2])

    def test_research_title(self):
        original = "[리서치 · 가상 인터뷰 질문 수정] 질문입니다."
        self.assertEqual(
            section("research", original, M.source), f"[리서치 · 검토안] 질문입니다.\n{M.source}"
        )
        link = "[기획 · 제안](https://example.org)"
        self.assertIn(link, section("product", link, M.source))
