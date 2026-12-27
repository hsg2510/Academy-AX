from dataclasses import replace

from ..test_team import Listener, M
from ..work import enqueue
from .graph import final_results
from .notices import Notices
from .routing import participants, visibility


class Dialog(Listener):
    def test_modes(self):
        self.assertEqual(visibility("[조용히] 협업해줘"), "silent")
        self.assertEqual(visibility("함께 토론해줘"), "meeting")
        self.assertEqual(visibility("협업 과정도 보여줘"), "live")
        self.assertEqual(visibility("일반 업무"), "summary")
        self.assertEqual(
            participants("기획, UX, 개발 담당자가 토론해줘", ["secretary"]),
            ["product", "ux", "engineering"],
        )
        for n, mode in enumerate(["summary", "silent", "live", "meeting"]):
            m = replace(M, ts=f"123456789{n}.000001")
            self.j.receive(m)
            enqueue(self.j, m, ("agent", "{}"))
            notices = Notices(self.j, m, mode, self.post)
            notices.emit("start", "secretary", "배정")
            notices.emit("ask", "ux", "질문", detail=True)
            self.assertEqual(self.post.call_count, [1, 0, 2, 2][n])
            for call in self.post.call_args_list:
                self.assertEqual(call.args[1], m)
            self.post.reset_mock()

    def test_summary_preserves_work(self):
        original = {
            "engineering": {"body": "원문", "patch": "diff"},
            "ux": {"error": "TimeoutError"},
        }
        summary = {"body": "후속 제안 · 기획이 확인"}
        result = final_results(original, summary, ["검토 필요"])
        self.assertIn("기획이 확인", result["secretary"]["body"])
        self.assertIn("검토 필요", result["secretary"]["body"])
        self.assertEqual(result["engineering"]["patch"], "diff")
        self.assertNotIn("body", result["ux"])

    def test_restart_plan_from_settled_cards(self):
        from unittest.mock import Mock

        from ..kanban import Card
        from .graph import Graph

        board = Mock()
        done = lambda role, body: Card(role, {"kind": "work"}, "done", {"body": body})
        cards = {"ux": done("ux", "화면"), "product": done("product", "요건")}
        for role, peer in [("ux", "product"), ("product", "ux")]:
            cards[f"review/1/{role}"] = Card(
                peer, {"kind": "review"}, "done", {"body": "검토", "revise": False}
            )
        cards["summary"] = Card("secretary", {"kind": "summary"}, "ready", None)
        board.cards.return_value = cards
        graph = Graph(board, M, {"roles": ["ux", "product"]}, Mock())
        self.assertIsNone(graph.advance())
        self.assertEqual(list(graph.ready), ["summary"])
        self.assertEqual(
            [row["text"] for row in graph.ready["summary"][1]["context"]],
            ["화면", "요건", "검토", "검토"],
        )
        board.add.assert_not_called()
