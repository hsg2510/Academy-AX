"""AX-RUN-09 role budgets apply across the whole job, including nested calls."""

import json
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from . import budget
from .inquiry.public import query_web
from .model import Hermes
from .providers import claude
from .runtime import run
from .sandbox import options
from .test_team import M
from .test_hermes import isolated_workflow

LIMITS = dict(secretary=1200, product=1200, research=1200, ux=2400, engineering=3600)


class Times(unittest.TestCase):
    def setUp(self):
        isolated_workflow(self)
        self.clock = patch("team.budget.time.monotonic", return_value=100)
        self.time = self.clock.start()
        self.addCleanup(self.clock.stop)
        self.model = Hermes(Path("/test"), dict(AX_MODEL="test", AX_KEY="test"))

    @patch("team.runtime.Context")
    def test_role_deadlines(self, context):
        context.return_value.initial.return_value = "{}"
        for role, limit in LIMITS.items():
            for quick in (True, False):
                with self.subTest(role=role, quick=quick):
                    windows = []

                    def call(r, p):
                        windows.append(budget.remaining(5000))
                        self.time.return_value += 30
                        return json.dumps(dict(action="finish", answer="draft"))

                    run(Mock(), M, role, call, quick=quick)
                    review = budget.REPORT_PROCESS_SECONDS if role == "research" else limit - 30
                    self.assertEqual(windows, [limit] if quick else [limit, review])
                    self.assertEqual(budget.remaining(5000), 5000)

    def test_codex(self):
        with patch(
            "team.model.subprocess.run", return_value=Mock(returncode=0, stdout='"done"')
        ) as proc:
            for role, seconds in LIMITS.items():
                with budget.task(role):
                    self.model(role, "action")
                    self.assertEqual(float(proc.call_args.kwargs["env"]["AX_TIMEOUT"]), 115)
                    self.assertEqual(proc.call_args.kwargs["timeout"], 150)
                    if role == "research":
                        with budget.writing():
                            self.model(role, "report")
                            self.assertEqual(
                                float(proc.call_args.kwargs["env"]["AX_TIMEOUT"]), 1200
                            )
                    self.model(role, "review")
                    self.assertEqual(float(proc.call_args.kwargs["env"]["AX_TIMEOUT"]), 115)
                    self.model("research", "advice")
                    self.assertEqual(float(proc.call_args.kwargs["env"]["AX_TIMEOUT"]), 115)
                    self.time.return_value += seconds - 60
                    self.model(role, "action")
                    self.assertLessEqual(float(proc.call_args.kwargs["env"]["AX_TIMEOUT"]), 60)
                    self.assertLessEqual(proc.call_args.kwargs["timeout"], 60)
                    self.time.return_value += 60
                    with self.assertRaises(TimeoutError):
                        self.model(role, "too late")
                    self.time.return_value -= seconds

    def test_claude_and_delegation(self):
        auth = Mock(
            returncode=0,
            stdout=json.dumps(
                dict(
                    loggedIn=True,
                    authMethod="claude.ai",
                    apiProvider="firstParty",
                    subscriptionType="max",
                )
            ),
        )
        response = Mock(
            returncode=0,
            stdout=json.dumps(
                dict(result="ok", is_error=False, modelUsage={"claude-opus-5-6": {}})
            ),
        )
        for owner, seconds in LIMITS.items():
            with (
                budget.task(owner),
                patch(
                    "team.providers.subprocess.run", side_effect=[auth, response, auth, response]
                ) as proc,
            ):
                self.assertEqual(claude("request"), "ok")
                self.assertEqual(proc.call_args.kwargs["timeout"], 175)
                self.time.return_value += seconds - 50
                self.assertEqual(claude("request"), "ok")
                self.assertEqual(proc.call_args.kwargs["timeout"], 50)

    def test_report_is_only_extra_for_research(self):
        for role, seconds in LIMITS.items():
            with budget.task(role):
                with budget.writing():
                    self.time.return_value += 100
                self.assertEqual(
                    budget.remaining(5000), seconds if role == "research" else seconds - 100
                )

    @patch("team.inquiry.public.subprocess.run")
    def test_web_search_limit(self, proc):
        """AX-RUN-09 cap one search at ten minutes or the remaining task time."""
        event = dict(type="item.completed", item=dict(type="agent_message", text="ok"))
        proc.return_value = Mock(returncode=0, stdout=json.dumps(event))
        for role, seconds in LIMITS.items():
            with self.subTest(role=role), budget.task(role):
                query_web("test")
                self.assertEqual(proc.call_args.kwargs["timeout"], 600)
                self.time.return_value += seconds - 90
                query_web("test")
                self.assertEqual(proc.call_args.kwargs["timeout"], 90)

    def test_workspace(self):
        for role in LIMITS:
            self.assertEqual(options("job", role, "image")[-2:], ["sleep", "3600"])
