"""Integration QA. Real team Hermes board and real Slack adapter, no external calls."""

import json
import time
from dataclasses import replace
from threading import Barrier, Event
from types import SimpleNamespace
from unittest.mock import Mock, patch

from ..dispatch import dispatch
from ..ledger import Ledger
from ..slack import _Session
from ..slack.fleet import Fleet
from ..test_team import Listener, M
from ..worker import ROLES
from .engine import Engine, pending


class Collaboration(Listener):
    def setUp(self):
        super().setUp()
        self.web = Mock()
        bots = {
            role: _Session(
                M.team, M.channel, f"U{n}", SimpleNamespace(web_client=getattr(self.web, role))
            )
            for n, role in enumerate(ROLES)
        }
        self.fleet = Fleet(bots)
        self.b.model.return_value = json.dumps({"roles": ["secretary"], "job": True, "web": False})
        self.engine = self.start()

    def start(self):
        engine = Engine(self.b, self.fleet.post, "", 0, None)
        self.addCleanup(engine.close)
        return engine

    def queue(self, text, n=0):
        m = replace(M, text=text, ts=f"123456789{n}.000001")
        self.j.receive(m)
        dispatch(self.b, m, self.fleet.identities, self.fleet.post, defer=True)
        return m

    def drain(self):
        for _ in range(150):
            self.engine.tick()
            if not pending(self.j) and not self.engine.busy:
                return
            time.sleep(0.02)
        self.fail("request stalled")

    def test_dialogue(self):
        m = self.queue("[회의] <@U1> <@U2> 과제 제출 방식을 토론해줘. 외부 검색 금지")
        barrier = Barrier(2, timeout=4)
        calls = []

        def worker(brain, event, role, data):
            calls.append((role, data))
            if event != m or data.get("topic"):
                return {"error": "BadScope"}
            if data["kind"] == "review":
                return {"body": "오류 피드백 " + data["context"][0]["text"][:5], "revise": True}
            if data["kind"] == "revise":
                return {"body": "오류 안내 보완"}
            if data["kind"] == "summary":
                return {"body": "후속 제안 · 실제 학생에게 확인"}
            if data["may_ask"] and not data["request"]:
                barrier.wait()
                if role == "ux":
                    return {"kind": "delegate", "target": "engineering", "text": "용량 확인"}
            if role == "engineering":
                return (
                    {"kind": "ask", "target": "research", "text": "표준 용량 확인"}
                    if data["may_ask"]
                    else {"body": "10MB 허용"}
                )
            return {"body": role + " 제출 한도"}

        with patch("team.collab.engine.perform", worker):
            self.drain()
        review = Ledger(self.j).get(m.ts)
        self.assertTrue(review)
        self.assertEqual(review["state"], "Draft")
        self.assertIn("후속 제안", review["body"])
        self.assertIn("사용자 판단", review["body"])
        self.assertEqual(review["body"].count("오류 안내 보완"), 6)
        self.assertEqual(len([d for r, d in calls if d["kind"] == "review"]), 6)
        first_review = next(d for r, d in calls if r == "product" and d["kind"] == "review")
        self.assertIn("용량 확인", str(first_review["context"]))
        self.assertIn("10MB 허용", str(first_review["context"]))
        self.assertEqual(
            [
                d["context"][-1]["text"]
                for r, d in calls
                if r == "ux" and d["kind"] == "work" and d["context"]
            ],
            ["10MB 허용"],
        )
        self.assertTrue(
            any(
                "표준 용량" in c.kwargs["text"]
                for c in self.web.engineering.chat_postMessage.call_args_list
            )
        )
        self.assertTrue(
            any(
                "10MB" in c.kwargs["text"]
                for c in self.web.engineering.chat_postMessage.call_args_list
            )
        )
        for call in self.web.mock_calls:
            self.assertEqual(call.kwargs["thread_ts"], M.thread)
        count = len(self.web.mock_calls)
        self.engine.tick()
        self.assertEqual(count, len(self.web.mock_calls))
        self.assertTrue(all(c.status == "done" for c in self.engine.board.cards(m.ts).values()))

    def test_restart(self):
        m = self.queue("[실시간] <@U2> <@U3> 같이 검토")
        with patch("team.collab.engine.perform", return_value={"body": "초안"}):
            self.engine.tick()
            for _, future, _ in self.engine.busy.values():
                future.result()
            self.engine.collect({m.ts: m})
            self.engine.close()
        self.engine = self.start()
        with patch(
            "team.collab.engine.perform", return_value={"body": "검토", "revise": False}
        ) as turn:
            self.drain()
        self.assertEqual(
            [c.args[3]["kind"] for c in turn.call_args_list], ["review", "review", "summary"]
        )
        self.assertEqual(sum("배정" in c.kwargs["text"] for c in self.web.mock_calls), 1)
        self.assertIn("초안", Ledger(self.j).get(m.ts)["body"])

    def test_stop(self):
        m = self.queue("[실시간] <@U2> <@U3> 같이 검토")
        release = Event()

        def worker(*args):
            release.wait(3)
            return {"body": "late"}

        with patch("team.collab.engine.perform", worker):
            self.engine.tick()
            self.queue("[협업 중단]", 1)
            self.engine.tick()
            release.set()
            self.drain()
        self.assertIsNone(Ledger(self.j).get(m.ts))
        self.assertTrue(all(c.status == "archived" for c in self.engine.board.cards(m.ts).values()))
        self.assertNotIn("late", str(self.web.mock_calls))

    def test_concurrent_requests(self):
        a = self.queue("<@U2> 작업 시작")
        b = self.queue("<@U3> 검토", 1)
        barrier = Barrier(2, timeout=3)

        def worker(brain, event, role, data):
            barrier.wait()
            return {"body": role}

        with patch("team.collab.engine.perform", worker):
            self.drain()
        self.assertIn("ux", Ledger(self.j).get(a.ts)["body"])
        self.assertIn("engineering", Ledger(self.j).get(b.ts)["body"])

    def test_delegated_patch(self):
        m = self.queue("[실시간] <@U2> 기능을 설계하고 개발에 구현을 맡겨줘")

        def worker(brain, event, role, data):
            if data.get("may_ask") and role == "ux":
                return {"kind": "delegate", "target": "engineering", "text": "구현"}
            if role == "engineering" and data["kind"] == "work":
                return {"body": "구현 결과", "patch": "delta"}
            return {"body": "설계", "revise": False}

        self.engine.upload = Mock()
        with patch("team.collab.engine.perform", worker):
            self.drain()
        self.assertIn("구현 결과", Ledger(self.j).get(m.ts)["body"])
        self.engine.upload.assert_called_once()
        self.assertEqual(self.engine.upload.call_args.args[1][0].read_text(), "delta")

    def test_native_backup(self):
        from ..kanban import Board
        from ..recovery import backup, restore

        self.engine.ensure_board()
        self.engine.board.add(M.ts, "r", "ux", {"kind": "work"})
        dest = self.root / "recovered"
        restore(backup(self.j, self.root / "backup"), dest)
        board = Board(dest)
        self.addCleanup(board.close)
        self.assertIn("r", board.cards(M.ts))

    def test_disconnect_and_recover(self):
        self.engine.ensure_board()
        self.engine.board.close()
        self.queue("<@U2> 작업 시작")
        with patch("team.collab.engine.perform", return_value={"body": "정상"}):
            self.engine.tick()
            second = self.queue("<@U2> 다른 작업", 1)
            self.drain()
        self.assertIn("정상", Ledger(self.j).get(second.ts)["body"])

    def test_no_backlog(self):
        self.engine.since = float(M.ts) + 3
        m = self.queue("[실시간] <@U2> <@U3> 검토")
        with patch("team.collab.engine.perform", return_value={"body": "저장", "revise": False}):
            self.drain()
        self.assertFalse(self.web.mock_calls)
        self.assertIn("저장", Ledger(self.j).get(m.ts)["body"])

    def test_live_reply_count(self):
        m = self.queue("[실시간] 기획 UX 개발 리서치 협업, 외부 검색 금지, 파일 없이")
        long_reply = "저장 상태와 같은 ID를 확인합니다. " * 28 + "마지막 안내입니다."

        def worker(brain, event, role, data):
            if role == "product" and data.get("may_ask"):
                return {"kind": "ask", "target": "ux", "text": "문구를 정해주세요."}
            if data["kind"] == "review":
                return {"body": f"{role} 검토입니다.", "revise": True}
            if data["kind"] == "revise":
                return {"body": long_reply if role == "engineering" else f"{role} 반영입니다."}
            if data["kind"] == "summary":
                return {"body": "[비서 · 검토안] 협업 결론입니다."}
            return {"body": f"{role} 완료 안내입니다."}

        with patch("team.collab.engine.perform", worker):
            self.drain()
        posts = [call.kwargs["text"] for call in self.web.mock_calls]
        self.assertEqual(len(posts), 8)
        self.assertTrue(all("업무를 시작" not in row for row in posts))
        self.assertIn("질문 → UX", posts[1])
        self.assertIn("답변 → 기획", posts[2])
        self.assertEqual(sum("1차 검토 →" in row for row in posts), 4)
        self.assertEqual(sum("검토 반영" in row for row in posts), 4)
        self.assertIn(long_reply, "\n".join(posts))
        self.assertIn("협업 결론입니다.", posts[-1])
        self.assertEqual(sum("검토 ID" in row for row in posts), 1)
        self.assertIn(long_reply, Ledger(self.j).get(m.ts)["body"])
        self.assertTrue(all(getattr(self.web, r).chat_postMessage.called for r in ROLES))
