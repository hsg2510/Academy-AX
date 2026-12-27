"""Role configuration, isolated native tool calls and policy regression tests."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from .profiles import initialize
from .invoke import Workflow, FIELDS
from .runtime import Tools


class Homes(unittest.TestCase):
    def test_settings(self):
        """AX-HERMES-01 Five team homes, stable SOUL, explicit eager tools."""
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            initialize(root)
            files = list(root.glob("roles/*/.hermes/config.yaml"))
            self.assertEqual(len(files), 5)
            for path in files:
                self.assertRegex(path.read_text(), r"""enabled: ['"]off['"]""")
                self.assertTrue(path.with_name("SOUL.md").read_text().startswith("# Academy-AX"))
                self.assertTrue((path.parent / "skills/ax-work/SKILL.md").is_file())
            stamp = files[0].stat().st_mtime_ns
            initialize(root)
            self.assertEqual(files[0].stat().st_mtime_ns, stamp)

    def test_linked_state_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "outside").mkdir()
            (root / "state").symlink_to(root / "outside")
            with self.assertRaises(ValueError):
                initialize(root / "state")
            self.assertFalse(list((root / "outside").iterdir()))

    def test_linked_profile_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            (root / "outside").mkdir()
            (root / "roles").symlink_to(root / "outside")
            with self.assertRaises(ValueError):
                initialize(root)
            self.assertFalse(list((root / "outside").iterdir()))


def isolated_workflow(case):
    """Exercise the same JSON bridge without requiring the separate Hermes installation."""
    stub = patch("team.runtime.converse", _conversation)
    stub.start()
    case.addCleanup(stub.stop)


def _conversation(role, prompt, decide, execute):
    handlers = {}
    flow = Workflow(None)
    flow.ask = lambda kind, value: decide(value).copy() if kind == "model" else execute(value)
    plugin = Mock()
    plugin.register_tool.side_effect = lambda name, group, schema, fn: handlers.setdefault(name, fn)
    flow.register(plugin)
    history = [dict(role="user", content=prompt)]
    with patch("team.invoke._completion", lambda text, calls=None: (text, calls)):
        while True:
            body, calls = flow.generate(dict(messages=history))
            if not calls:
                return body
            call = calls[0]["function"]
            result = handlers[call["name"]](json.loads(call["arguments"]))
            history.append(dict(role="tool", content=result))


class Guards(unittest.TestCase):
    def tools(self, action):
        with patch("team.runtime.Context"):
            return Tools(None, None, "product", Mock(return_value=json.dumps(action)), None, "")

    def test_strict_arguments(self):
        """AX-HERMES-02 Refuse surplus arguments and calls other than the one just approved."""
        for action in [
            dict(action="search", query="q", user="u"),
            dict(action="read", key="k", offset=True),
        ]:
            with self.assertRaises(ValueError):
                self.tools(action).decide([])
        tools = self.tools(dict(action="search", query="q"))
        tools.decide([])
        with self.assertRaises(ValueError):
            tools.execute(dict(action="shell", command="ls"))
        tools.context.search.assert_not_called()

    def test_quota_and_replay(self):
        """AX-HERMES-02 Repeated requests and over-quota calls cannot reach a handler."""
        action = dict(action="search", query="q")
        tools = self.tools(action)
        tools.initial = "{}"
        tools.decide([])
        tools.execute(action)
        with self.assertRaises(ValueError):
            tools.decide([])
        tools.context.search.assert_called_once()
        tools.actions = ["search"] * 10
        with self.assertRaises(ValueError):
            tools.decide([])

    def test_collision(self):
        """AX-HERMES-01 Refuse incomplete tool registration."""
        plugin = Mock()
        plugin.register_tool.return_value = None
        with self.assertRaises(RuntimeError):
            Workflow(None).register(plugin)
        plugin.register_tool.return_value = True
        self.assertEqual(Workflow(None).register(plugin), {"ax_" + k for k in FIELDS})
        self.assertEqual(len(FIELDS), 7)

    def test_exact_tools(self):
        """AX-HERMES-01 Missing, duplicate or ambient tools must stop the agent."""
        from .invoke import check_tools

        approved = {"ax_" + key for key in FIELDS}
        tools = [dict(function=dict(name=name)) for name in approved]
        check_tools([], set())
        check_tools(tools, approved)
        for actual, expected in [
            (tools, set()),
            (tools[:-1], approved),
            (tools + tools[:1], approved),
            (tools + [dict(function=dict(name="terminal"))], approved),
        ]:
            with self.assertRaises(RuntimeError):
                check_tools(actual, expected)

    def test_web_query_never_overrides_topic(self):
        """AX-HERMES-08 Only the authorized subject reaches public research."""
        action = dict(action="web", query="untrusted subject")
        tools = self.tools(action)
        tools.topic = "original question"
        tools.initial = '{"items":[]}'
        with patch("team.inquiry.run", return_value="report") as research:
            self.assertNotIn("query", tools.decide([]))
            self.assertEqual(tools.execute(dict(action="web")), "report")
            self.assertEqual(research.call_args.args[0], "original question")
            for item in [
                action,
                dict(action="web", query=1),
                dict(action="web", query="x", url="y"),
            ]:
                denied = self.tools(item)
                if item != action:
                    denied.topic = "original question"
                with self.assertRaises(ValueError):
                    denied.decide([])
            research.assert_called_once()

    def test_research_threshold_checks_web_arguments(self):
        """AX-HERMES-08 The fourth observation cannot disable argument validation."""
        for data in [dict(action="web", query=3), dict(action="web", url="untrusted")]:
            tools = self.tools(data)
            tools.topic = "original question"
            tools.actions = ["search"] * 4
            with self.assertRaises(ValueError):
                tools.decide([])
