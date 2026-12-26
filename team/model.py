import json
import subprocess
import sys
from pathlib import Path
from typing import Mapping

from .budget import REPORT_PROCESS_SECONDS, REPORT_SECONDS, remaining, writing_report
from .worker import POLICY, ROLES


def initialize(root: Path) -> None:
    for role, (label, duty) in ROLES.items():
        home = root / "roles" / role / ".hermes"
        home.mkdir(parents=True, exist_ok=True, mode=0o700)
        (home / "SOUL.md").write_text(f"# Academy-AX {label}\n\n{duty}\n\n{POLICY}\n")


class Hermes:
    def __init__(self, root: Path, settings: Mapping[str, str]):
        self.root = root
        self.key = settings.get("AX_KEY", "").strip()
        self.model = settings.get("AX_MODEL", "").strip()
        self.url = settings.get("AX_URL", "https://api.openai.com/v1")
        if not self.key or not self.model or not self.url.startswith(("https://", "http://127.0.0.1:")):
            raise ValueError("AX_KEY, AX_MODEL and secure AX_URL required")

    def environment(self, role: str) -> dict:
        if role not in ROLES:
            raise ValueError("invalid role")
        home = self.root / "roles" / role
        return dict(
            HOME=str(home),
            HERMES_HOME=str(home / ".hermes"),
            PATH="/usr/bin:/bin",
            LANG="en_US.UTF-8",
            AX_KEY=self.key,
            AX_MODEL=self.model,
            AX_URL=self.url,
        )

    def __call__(self, role, prompt):
        return self.invoke(role, prompt, False)

    def invoke(self, role, prompt, actions):
        env = self.environment(role)
        if actions:
            env["AX_ACTIONS"] = "1"
        report = role == "research" and not actions and writing_report()
        timeout = remaining(REPORT_PROCESS_SECONDS if report else 150)
        env["AX_TIMEOUT"] = str(max(1, min(REPORT_SECONDS if report else 115, timeout - 10)))
        run = subprocess.run(
            [sys.executable, "-I", str(Path(__file__).with_name("invoke.py").resolve())],
            env=env,
            cwd=env["HOME"],
            input=prompt,
            text=True,
            capture_output=True,
            timeout=timeout,
        )
        if run.returncode == 124:
            raise TimeoutError("model deadline exceeded")
        if run.returncode:
            raise RuntimeError("Hermes invocation failed")
        result = json.loads(run.stdout.strip().splitlines()[-1])
        if not isinstance(result, str) or not result.strip():
            raise ValueError("empty response")
        return result


class Subscription(Hermes):
    def __init__(self, root: Path, account: Path):
        super().__init__(
            root,
            dict(AX_MODEL="gpt-6.3-astra", AX_KEY="subscription-only", AX_URL="http://127.0.0.1:1/v1"),
        )
        self.account = account
        self.cli = account / ".local/bin/codex"
        result = subprocess.run(
            [str(self.cli), "login", "status"],
            text=True,
            capture_output=True,
            env=self.environment("secretary"),
            timeout=10,
        )
        if result.returncode or "logged in using chatgpt" not in (result.stderr + result.stdout).lower():
            raise ValueError("Codex ChatGPT login required")

    def environment(self, role: str) -> dict:
        return dict(
            super().environment(role), AX_CLI=str(self.cli), CODEX_HOME=str(self.account / ".codex")
        )
