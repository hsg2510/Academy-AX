"""AX-RUN-07 Slack permalinks are internal references, not public search terms."""

import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path
from unittest.mock import Mock, patch

from .attention import Context
from .brain import Brain
from .journal import Journal
from .scope import public_topic
from .test_team import M
from .test_hermes import isolated_workflow
from .work import enqueue, handle


class Linked(unittest.TestCase):
    def setUp(self):
        isolated_workflow(self)
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.j = Journal(Path(d.name), M.team, M.channel)
        self.b = Brain(self.j, Mock())
        self.j.archive(
            replace(
                M,
                text="맞춤형 문제풀이 강의 영상, 수학 레벨테스트, 문제은행 및 오답 관리. 비즈기밀 20만원 somebody@example.com <https://example.com>",
            )
        )
        self.ts = "1234567891.000001"
        self.m = replace(
            M,
            ts=self.ts,
            thread=self.ts,
            text=f"<@U555> <{M.source}|{M.source}> 이 기능 사전 리서치 진행해줘. 기술 오픈소스",
        )
        self.choice = dict(roles=["research"], job=True, web=True, formats=[])

    def test_scope(self):
        topic = public_topic(self.j, self.m)
        self.assertIn(self.m.text, topic)
        for term in (
            "강의 영상",
            "레벨테스트",
            "문제은행",
            "오픈소스",
            "20만원",
            "somebody@example.com",
        ):
            self.assertIn(term, topic)
        initial = json.loads(Context(self.b, self.m, "research").initial())
        self.assertEqual(initial["items"][0]["origin"], M.source)
        self.assertTrue(initial["items"][0]["referenced"])

    def test_denied(self):
        for url in (
            M.source.replace("C123", "C999"),
            M.source.replace("ax-academy", "foreign"),
            M.source + "99",
            M.source.replace("1234567890", "1234567899"),
        ):
            bad = replace(self.m, text=f"<{url}|{M.source}> 이 기능 조사해줘")
            topic = public_topic(self.j, bad)
            self.assertIn(bad.text, topic)
            self.assertNotIn("20만원", topic)
        self.assertIn(
            "20만원", public_topic(self.j, replace(self.m, text=M.source + "?thread_ts=" + M.ts))
        )
        self.assertFalse(
            public_topic(self.j, replace(self.m, text=self.m.text + " 외부 검색 금지"))
        )

    def test_explicit(self):
        m = replace(self.m, text=f"[심층조사] {M.source} 이 기능 기술 오픈소스")
        self.j.receive(m)
        task = ("deep", m.text.split(" ", 1)[1])
        enqueue(self.j, m, task)
        with patch("team.inquiry.run", return_value="good") as collect:
            handle(self.b, m, task, Mock(), "", Mock())
        self.assertIn(M.source, collect.call_args.args[0])
        self.assertIn("문제은행", collect.call_args.args[0])

    def test_recovery(self):
        """AX-RUN-07 reissue a failed job once without queueing another broadcast."""
        from .jobs import recover_research
        from .runtime import Result

        m = self.m
        self.j.receive(m)
        task = ("agent", json.dumps(self.choice))
        enqueue(self.j, m, task)
        post = Mock()
        with patch("team.jobs.run", side_effect=ValueError):
            handle(self.b, m, task, post, "", Mock())
        post.reset_mock()
        result = Result("재실행한 조사 결과", actions=("web",))
        self.assertFalse(recover_research(self.b, replace(m, user="U999"), result, post, Mock()))
        self.assertTrue(recover_research(self.b, m, result, post, Mock()))
        self.assertFalse(recover_research(self.b, m, result, post, Mock()))
        post.assert_called_once()
        self.assertIn(result.body, post.call_args.args[2])

    def test_review_timeout(self):
        """AX-RUN-07 a valid web report survives an optional summary failure."""
        from .runtime import run

        model = Mock(side_effect=[json.dumps(dict(action="web")), RuntimeError("summary failed")])
        with patch("team.inquiry.run", return_value="보고서" * 17000):
            result = run(self.b, self.m, "research", model, topic=self.m.text)
        self.assertEqual("보고서" * 17000, result.body)

    def test_missing_subject_filter(self):
        """AX-RUN-07 technology names and arbitrary prose are not eligibility rules."""
        from .dispatch import route

        self.b.model.return_value = json.dumps(self.choice)
        for q in (
            "비공개 저장소 접근제어 구현 방법",
            "로그인 없이 보는 공개 데모",
            "no code tools",
            "API 키 관리 사례",
            "가격 제외 UX 벤치마크",
        ):
            self.assertTrue(route(self.b, replace(self.m, text=q), {})["web"])

    def test_long_internal_search(self):
        self.assertIn(
            "items", json.loads(Context(self.b, self.m, "research").search("검색어 " * 900))
        )

    def test_follow_up_link(self):
        self.j.archive(self.m)
        m = replace(self.m, text="이대로 리서치", ts="1234567892.000001")
        self.assertIn("20만원", public_topic(self.j, m))

    def test_classifier_failure(self):
        from .dispatch import route

        self.b.model.side_effect = RuntimeError()
        self.assertTrue(route(self.b, self.m, {"U555": "research"})["web"])

    def test_fake_link(self):
        from .runtime import run

        url = "https://example.com/fabricated"
        model = Mock(
            side_effect=[
                json.dumps(dict(action="web")),
                json.dumps(dict(action="open", url=url)),
                json.dumps(dict(action="finish", answer="결과")),
                "검토",
            ]
        )
        with (
            patch("team.inquiry.run", return_value="[1] " + url),
            patch("team.ingest.fetch", return_value=("text/plain", b"answer")) as fetch,
        ):
            result = run(self.b, self.m, "research", model, topic=self.m.text)
            fetch.assert_not_called()
            self.assertIn(url, result.body)

    def test_web_timeout(self):
        """AX-RUN-07 preserve stage name on provider timeouts instead of a generic input rejection."""
        import subprocess

        from team.inquiry import ResearchError, run

        with patch("team.inquiry.query_web", side_effect=subprocess.TimeoutExpired("codex", 10)):
            with self.assertRaises(ResearchError) as result:
                run("질문", "", Mock())
        self.assertEqual(result.exception.stage, "WebTimeout")

    def test_review_budget(self):
        """AX-RUN-07 allow long Research reports within the outer job deadline."""
        from .budget import budget, writing
        from .model import Hermes

        model = Hermes(self.j.folder, dict(AX_MODEL="test", AX_KEY="test"))
        with patch(
            "team.model.subprocess.run", return_value=Mock(returncode=0, stdout='"done"')
        ) as run:
            with writing():
                model("research", "검토")
            self.assertGreater(float(run.call_args.kwargs["env"]["AX_TIMEOUT"]), 150)
            with writing(), budget(50):
                model("research", "검토")
            self.assertLessEqual(run.call_args.kwargs["timeout"], 50)


class Writing(unittest.TestCase):
    def test_full_window(self):
        """AX-RUN-08 allow 20 minutes after 410s of search without changing the next caller."""
        from .budget import budget, remaining
        from .inquiry import run
        from .inquiry.public import Evidence
        from .model import Hermes

        t = [1000]

        def search(question):
            t[0] += 410
            return Evidence("s", (), True)

        def respond(*args, **kwargs):
            self.assertEqual(float(kwargs["env"]["AX_TIMEOUT"]), 1200)
            self.assertGreater(kwargs["timeout"], 1200)
            t[0] += 1199
            return Mock(returncode=0, stdout='"final draft"')

        with (
            patch("team.budget.time.monotonic", side_effect=lambda: t[0]),
            patch("team.model.subprocess.run", side_effect=respond),
            patch("team.inquiry.query_web", side_effect=search),
        ):
            with budget(720):
                answer = run(
                    "test", "", Hermes(Path("/test"), dict(AX_MODEL="test", AX_KEY="test"))
                )
                self.assertIn("final draft", answer)
                self.assertEqual(remaining(720), 310)
        self.assertEqual(remaining(5000), 5000)

    def test_ordinary_work(self):
        """AX-RUN-08 other role and tool timeouts are not granted 20 minutes."""
        from .model import Hermes

        model = Hermes(Path("/test"), dict(AX_MODEL="test", AX_KEY="test"))
        with patch(
            "team.model.subprocess.run", return_value=Mock(returncode=0, stdout='"ok"')
        ) as call:
            model("product", "test")
            model("research", "action")
            self.assertEqual(
                [float(c.kwargs["env"]["AX_TIMEOUT"]) for c in call.call_args_list], [115, 115]
            )

    def test_stop_retry(self):
        """AX-RUN-08 the middleware ends after one CLI timeout instead of starting a second CLI."""
        import os
        import subprocess
        import types

        from .invoke import subscription

        mock = types.ModuleType("openai.types.chat")
        mock.ChatCompletion = Mock()
        env = dict(
            HOME="/test",
            PATH="/bin",
            CODEX_HOME="/test",
            LANG="C",
            AX_CLI="test",
            AX_MODEL="test",
            AX_TIMEOUT="1200",
        )
        with (
            patch.dict("sys.modules", {"openai.types.chat": mock}),
            patch.dict(os.environ, env),
            patch("subprocess.run", side_effect=subprocess.TimeoutExpired("test", 1200)) as proc,
        ):
            with self.assertRaises(SystemExit):
                subscription({"messages": []})
            proc.assert_called_once()
            self.assertEqual(proc.call_args.kwargs["timeout"], 1200)
