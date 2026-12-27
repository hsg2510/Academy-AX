"""Role configuration, isolated native tool calls and policy regression tests."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from .brain import Brain
from .journal import Journal
from .profiles import initialize
from .runtime import run
from .test_team import M


class Native(unittest.TestCase):
    def test_actual_hermes(self):
        """AX-HERMES-02 A real Hermes conversation, a scripted model and a local test tool."""
        with tempfile.TemporaryDirectory() as tmp:
            brain = Brain(Journal(Path(tmp), M.team, M.channel))
            model = Mock(
                side_effect=[
                    '{"action":"search","query":"교실"}',
                    '{"action":"finish","answer":"초안"}',
                    "검토 완료",
                ]
            )
            with patch("team.runtime.Context.search", return_value="AX_OBSERVATION") as search:
                result = run(brain, M, "product", model)
            search.assert_called_once_with("교실")
            self.assertEqual(result.body, "검토 완료")
            self.assertEqual(result.actions, ("search",))
            prompt = model.call_args_list[1].args[1]
            self.assertEqual(prompt.count("# Academy-AX 기획"), 1)
            self.assertEqual(prompt.count("AX 업무 도구 사용법"), 1)
            self.assertIn("tool_call_id", prompt)
            self.assertIn("ax_search", prompt)
            self.assertIn("AX_OBSERVATION", prompt)
            self.assertNotIn("AX_OBSERVATION", model.call_args_list[0].args[1])
            self.assertIn("AX_OBSERVATION", model.call_args_list[2].args[1])

    def test_subscription(self):
        """AX-HERMES-01 AX-HERMES-02 Exercise the installed middleware without credentials."""
        from .providers import Provider
        from .model import Subscription

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            initialize(root)
            binary = root / ".local/bin/codex"
            binary.parent.mkdir(parents=True)
            binary.write_text("""#!/usr/bin/python3
import sys, os
if sys.argv[1:] == ["login","status"]:
    print("Logged in using ChatGPT")
    sys.exit()
assert sys.argv[1] == 'exec'
assert 'web_search="disabled"' in sys.argv
assert 'read-only' in sys.argv and '--ignore-user-config' in sys.argv
assert all(k not in os.environ for k in ['AX_KEY','AX_CHANNEL','HERMES_HOME','AX_SECRETARY_APP'])
prompt = sys.stdin.read()
assert prompt.count('# Academy-AX 기획') == 1
if '독립적으로 검토' in prompt:
    assert 'AX_OBSERVATION' in prompt and 'AX 업무 도구 사용법' not in prompt
    print('검토 완료')
elif 'AX_OBSERVATION' in prompt:
    print('{"action":"finish","answer":"초안"}')
else:
    assert 'AX 업무 도구 사용법' in prompt
    print('{"action":"search","query":"교실"}')
""")
            binary.chmod(0o700)
            brain = Brain(Journal(root, M.team, M.channel))
            model = Provider(Subscription(root, root), M, root / "unused")
            with patch("team.runtime.Context.search", return_value="AX_OBSERVATION"):
                result = run(brain, M, "product", model)
            self.assertEqual(result.body, "검토 완료")
            self.assertEqual(result.actions, ("search",))

    def test_dispatch_to_patch(self):
        """AX-HERMES-02 AX-HERMES-06 A synthetic Slack event reaches real Hermes and Docker."""
        import json
        import subprocess
        from dataclasses import replace
        from .dispatch import dispatch
        from .ledger import Ledger
        from .work import handle

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp).resolve()
            repo = root / "repo"
            (repo / "team").mkdir(parents=True)
            source = repo / "team/example.py"
            source.write_text("print(1)\n")
            m = replace(M, text="<@U123> 코드 수정하고 테스트해줘")
            journal = Journal(root / "data", M.team, M.channel)
            journal.receive(m)
            model = Mock(
                side_effect=[
                    '{"roles":["engineering"],"job":true,"web":false}',
                    json.dumps(
                        dict(
                            action="shell",
                            command="echo 'print(42)' >team/example.py && python team/example.py",
                        )
                    ),
                    '{"action":"finish","answer":"수정안"}',
                    "검토 완료",
                ]
            )
            brain = Brain(journal, model)
            post, upload = Mock(), Mock()
            dispatch(brain, m, {"U123": "engineering"}, post)
            task = Ledger(journal).pending()[1]
            with patch("team.runtime.REPO", repo):
                handle(brain, m, task, post, "", upload)
                handle(brain, m, task, post, "", upload)
            self.assertIn("exit=0", model.call_args_list[2].args[1])
            self.assertIn("+print(42)", model.call_args_list[-1].args[1])
            post.assert_called_once()
            upload.assert_called_once()
            (proposal,) = upload.call_args.args[1]
            self.assertEqual(proposal.suffix, ".patch")
            subprocess.run(
                ["git", "apply", "--check"], cwd=repo, input=proposal.read_bytes(), check=True
            )
            self.assertEqual(source.read_text(), "print(1)\n")
