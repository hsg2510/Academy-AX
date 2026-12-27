"""Exercise interrupted jobs with the normal journal, bridge and delivery path."""

import json
from types import SimpleNamespace
from unittest.mock import Mock, patch

from .commands import operate
from .test_hermes import isolated_workflow
from .test_team import Listener, M
from .work import enqueue, handle


class Interruptions(Listener):
    def setUp(self):
        super().setUp()
        isolated_workflow(self)

    def perform(self, role):
        choice = dict(roles=[role], web=role == "research", formats=[])
        task = ("agent", json.dumps(choice))
        self.j.receive(M)
        enqueue(self.j, M, task)
        handle(self.b, M, task, self.post, "", Mock())
        self.post.assert_called_once()
        status = operate(self.j, SimpleNamespace(action="status"))["recent_runs"][0]
        self.assertEqual(status["delivery"], "posted")
        return self.post.call_args.args[2], status["roles"][role]

    def research(self, response):
        url = "https://example.org/policy"
        self.b.model.side_effect = [
            '{"action":"web"}',
            json.dumps(dict(action="open", url=url)),
            '{"action":"finish","answer":"요약"}',
            "독립 검토 완료",
        ]

        def report(question, context, model, opened, *, on_issue):
            opened([url])
            return "# 심층 조사 · 검토 전\n\n조사 본문"

        with (
            patch("team.inquiry.run", report),
            patch("team.ingest.fetch", side_effect=[response]) as fetch,
            patch("team.ingest.extract.native") as native,
        ):
            body, record = self.perform("research")
            fetch.assert_called_once_with(url)
            native.assert_not_called()
        self.assertIn("독립 검토 완료", body)
        self.assertEqual(body.count("조사 본문"), 1)
        self.assertEqual(record["actions"], ["web", "open"])
        self.assertNotIn(url, json.dumps(record))
        return self.b.model.call_args.args[1], record

    def test_html(self):
        """AX-RUN-10 The AI Hub response includes a charset parameter."""
        review, _ = self.research(("text/html;charset=utf-8", "<p>공공 자료</p>".encode()))
        self.assertIn("공공 자료", review)
        self.assertNotIn("<p>", review)

    def test_encoding(self):
        """AX-RUN-10 Preserve the original encoding and text MIME allowlist."""
        from .runtime import _open

        for kind in ("Text/HTML", "text/plain", "text/markdown"):
            response = (kind + "; charset=EUC-KR", "한글".encode("euc-kr"))
            with patch("team.ingest.fetch", return_value=response):
                self.assertEqual(_open("https://example.org"), "한글")

    def test_unavailable(self):
        """AX-RUN-10 AX-RUN-12 Unavailable evidence cannot abort or leak through review."""
        review, record = self.research(OSError("sensitive data"))
        self.assertIn("열람 실패", review)
        self.assertNotIn("sensitive data", review + json.dumps(record))
        self.assertEqual(record["issues"], [dict(stage="open", error="OSError")])

    def test_binary(self):
        """AX-RUN-10 Refuse mislabeled binary data without launching OCR."""
        review, record = self.research(("text/html", b"%PDF-1.7"))
        self.assertEqual(record["issues"][0]["error"], "UnsupportedPageType")
        self.assertIn("열람 실패", review)

    def test_prepare(self):
        """AX-RUN-12 A pre-Docker validation failure keeps the stage and no raw inputs."""
        self.b.model.return_value = '{"action":"shell","command":"echo private-argument"}'
        with patch("team.runtime.Sandbox") as sandbox:
            box = sandbox.return_value.__enter__
            box.side_effect = ValueError("private-detail")
            body, record = self.perform("engineering")
            box.return_value.run.assert_not_called()
        self.assertIn("사본 준비", body)
        self.assertEqual(record["actions"], ["shell"])
        self.assertEqual(record["error"], "ValueError")
        self.assertEqual(record["issues"], [dict(stage="sandbox.prepare", error="ValueError")])
        self.assertNotIn("private", body + json.dumps(record))

    def test_summary(self):
        """AX-RUN-12 A preserved report still records a failed model turn."""
        self.b.model.side_effect = ['{"action":"web"}', RuntimeError("private")]
        with patch("team.inquiry.run", return_value="보고서"):
            body, record = self.perform("research")
        self.assertIn("보고서", body)
        self.assertEqual(record["issues"], [dict(stage="model", error="RuntimeError")])
        self.assertNotIn("private", body + json.dumps(record))

    def test_open_quota(self):
        """AX-RUN-10 A third requested page ends tool use and preserves independent review."""
        from .inquiry.public import Evidence

        urls = tuple(f"https://example.org/{i}" for i in range(3))
        self.b.model.side_effect = [
            '{"action":"web"}',
            "작성된 본문",
            *(json.dumps(dict(action="open", url=url)) for url in urls),
            "독립 검토 완료",
        ]
        with (
            patch("team.inquiry.query_web", return_value=Evidence("자료", urls, True)),
            patch("team.ingest.fetch", return_value=("text/plain", b"evidence")) as fetch,
        ):
            body, record = self.perform("research")
        self.assertEqual([c.args[0] for c in fetch.call_args_list], list(urls[:2]))
        self.assertEqual(record["actions"], ["web", "open", "open"])
        self.assertIn("독립 검토 완료", body)
        self.assertIn("작성된 본문", body)
        self.assertIn("evidence", self.b.model.call_args.args[1])

    def test_repeat_after_quota(self):
        """AX-RUN-10 A repeat after the quota cannot cause a fetch or discard review."""
        from .inquiry.public import Evidence

        urls = ("https://example.org/a", "https://example.org/b")
        self.b.model.side_effect = [
            '{"action":"web"}',
            "본문",
            *(json.dumps(dict(action="open", url=url)) for url in (*urls, urls[-1])),
            "독립 검토 완료",
        ]
        with (
            patch("team.inquiry.query_web", return_value=Evidence("자료", urls, True)),
            patch("team.ingest.fetch", return_value=("text/plain", b"evidence")) as fetch,
        ):
            body, _ = self.perform("research")
        self.assertEqual(fetch.call_count, 2)
        self.assertIn("독립 검토 완료", body)

    def test_fallbacks(self):
        """AX-RUN-12 Log model and writing failures even if earlier notes survive."""
        from .inquiry.public import Evidence

        self.b.model.side_effect = [
            RuntimeError("private"),
            TimeoutError("private"),
            '{"action":"finish","answer":"요약"}',
            "검토 완료",
        ]
        with patch("team.inquiry.query_web", return_value=Evidence("조사 메모", (), True)):
            body, record = self.perform("research")
        self.assertIn("조사 메모", body)
        self.assertNotIn("private", body + json.dumps(record))
        self.assertEqual(record["issues"], [
            dict(stage="model", error="RuntimeError"),
            dict(stage="report", error="TimeoutError"),
        ])

    def test_followup(self):
        """AX-RUN-12 Only the owner's earlier same-thread diagnostic fields reach Engineering."""
        from dataclasses import replace
        from .runtime import run
        from .ledger import Ledger

        other = replace(M, ts="1234567891.000001", user="U999")
        separate = replace(M, ts="1234567892.000001", thread="1234567892.000001")
        future = replace(M, ts="1234567899.000001")
        ask = replace(M, ts="1234567895.000001", text="추가 작업이 중단된 원인 파악해줘")
        for m in (M, other, separate, future):
            self.j.receive(m)
            self.j.finish(m, "")
            issue = dict(stage="open", error="UnsupportedPageType" if m == M else "TimeoutError")
            row = dict(body="hidden-body", patch="hidden-patch", actions=["web", "open"], issues=[issue])
            with self.j.transaction() as db:
                db.execute("INSERT INTO runs VALUES(?,?,'posted')", (m.ts, json.dumps(dict(research=row))))

        def prompt(role):
            model = Mock(return_value="답변")
            run(self.b, ask, role, model, quick=True)
            return model.call_args.args[1]

        evidence = prompt("engineering")
        self.assertIn("UnsupportedPageType", evidence)
        self.assertIn('["web", "open"]', evidence)
        for private in ("hidden-body", "hidden-patch", "TimeoutError"):
            self.assertNotIn(private, evidence)
        self.assertNotIn("UnsupportedPageType", prompt("product"))
        ledger = Ledger(self.j)
        key = ledger.create(M, "research", "보고서")
        ledger.transition(replace(ask, ts="1234567896.000001"), key, "반려")
        self.assertNotIn("UnsupportedPageType", prompt("engineering"))
