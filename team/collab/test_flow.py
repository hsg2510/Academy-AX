from dataclasses import replace
from threading import Barrier

from ..dispatch import dispatch
from ..test_team import Listener, M, quick
from .engine import Engine
from .graph import permitted
from .notices import Notices


class Flow(Listener):
    def test_pool(self):
        engine = Engine(self.b, self.post, "", 0, None)
        self.addCleanup(engine.close)
        start = Barrier(4, timeout=3)
        for role in ("research", "engineering", "ux"):
            self.assertTrue(engine.submit(role, M.ts, start.wait, lambda result: None))
        self.assertFalse(engine.submit("product", M.ts, start.wait, None))
        self.assertFalse(engine.submit("ux", "other", start.wait, None))
        start.wait()
        self.assertEqual(len(engine.busy), 3)

    def test_queue_and_cancel(self):
        m = replace(M, text="[실시간] <@U1> <@U2> 외부 검색 금지, 같이 설계해줘")
        self.j.receive(m)
        self.b.model.return_value = quick("ux")
        ids = {"U1": "ux", "U2": "engineering"}
        dispatch(self.b, m, ids, self.post)
        import json

        from ..ledger import Ledger

        args = json.loads(Ledger(self.j).pending()[1][1])
        self.assertEqual(args["roles"], ["ux", "engineering"])
        self.assertEqual(args["mode"], "live")
        self.assertFalse(args["web"])
        notices = Notices(self.j, m, "live", self.post)
        self.post.side_effect = TimeoutError()
        notices.emit("a", "ux", "시작")
        notices.emit("a", "ux", "재전송")
        self.post.assert_called_once()
        self.post.side_effect = None
        for n, user, thread in [(1, "U2", m.thread), (2, M.user, "other"), (3, M.user, m.thread)]:
            stop = replace(
                m, ts=f"123456789{n}.000001", thread=thread, user=user, text="[협업 중단]"
            )
            self.j.receive(stop)
            dispatch(self.b, stop, ids, self.post)
            self.assertEqual(Ledger(self.j).pending() is None, n == 3)
        notices.emit("late", "ux", "늦은 결과")
        self.assertEqual(self.post.call_count, 4)
        self.b.model.assert_called_once()

    def test_limits(self):
        request = {"kind": "ask", "target": "product", "text": "가격 근거"}
        self.assertTrue(permitted(request, ["ux"], []))
        self.assertFalse(permitted(request, ["product", "ux"], []))
        self.assertFalse(permitted(request, ["ux", "research", "secretary", "engineering"], []))
        self.assertFalse(permitted(request, ["ux"], [request]))
        self.assertFalse(permitted(request, ["ux"], [{"kind": "review"}] * 15))
        self.assertFalse(permitted(dict(request, target="ux"), ["ux"], []))

    def test_prepared_is_never_reexecuted(self):
        import json
        from unittest.mock import patch

        from ..jobs import _save
        from ..ledger import Ledger
        from ..work import enqueue

        self.j.receive(M)
        enqueue(self.j, M, ("agent", json.dumps({"roles": ["ux"], "web": False, "formats": []})))
        _save(self.j, M, {"ux": {"body": "보존한 결과"}})
        e = Engine(self.b, self.post, "", 0, None)
        self.addCleanup(e.close)
        with patch("team.collab.engine.Board") as opened:
            e.tick()
            opened.assert_not_called()
        self.assertIn("보존한 결과", Ledger(self.j).get(M.ts)["body"])

    def test_nested_report_clock(self):
        from unittest.mock import patch

        from .. import budget

        with (
            patch("team.budget.time.monotonic", return_value=1) as clock,
            budget.budget(20),
            budget.task("research"),
        ):
            with budget.task("research"), budget.writing():
                clock.return_value += 21
            self.assertEqual(budget.remaining(50), 20)

    def test_named_participants_win_over_classifier(self):
        from .routing import configure

        m = replace(M, text="[회의] 기획, UX, 개발 담당자가 토론해줘")
        pick = configure(m, {"roles": ["product", "ux"]}, {})
        self.assertEqual(pick["roles"], ["product", "ux", "engineering"])

    def test_expiry_survives_restart_and_new_roles_start_at_claim(self):
        from ..journal import Journal
        from ..work import enqueue
        from .engine import deadline

        self.j.receive(M)
        enqueue(self.j, M, ("agent", "{}"))
        self.assertEqual(deadline(self.j, M, "ux", ["ux"], lambda: 0), 2400)
        reopened = Journal(self.root, M.team, M.channel)
        self.assertEqual(
            deadline(reopened, M, "engineering", ["ux", "engineering"], lambda: 2100), 2400
        )
        self.assertEqual(deadline(reopened, M, "ux", ["ux"], lambda: 2300), 2400)
        self.assertEqual(deadline(reopened, M, "secretary", ["secretary"], lambda: 3000), 4200)

    def test_held_never_restarts(self):
        from unittest.mock import patch

        from ..work import enqueue

        self.j.receive(M)
        enqueue(self.j, M, ("agent", "{}"))
        e = Engine(self.b, self.post, "", 0, None)
        self.addCleanup(e.close)

        def broken(result):
            raise RuntimeError("claim")

        e.submit("ux", M.ts, lambda: None, broken)
        e.busy["ux"][1].result()
        with patch.object(e, "schedule") as schedule:
            e.tick()
            e.tick()
            schedule.assert_not_called()
        self.post.assert_called_once()
