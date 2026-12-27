import json
import subprocess
from pathlib import Path
from typing import Mapping

from .budget import REPORT_PROCESS_SECONDS, REPORT_SECONDS, remaining, writing_report
from .codex import MODEL
from .worker import ROLES
from .session import program


class Hermes:
    def __init__(self, root: Path, settings: Mapping[str, str]):
        self.root = root
        self.key = settings.get("AX_KEY", "").strip()
        self.model = settings.get("AX_MODEL", "").strip()
        self.url = settings.get("AX_URL", "https://api.openai.com/v1")
        if (
            not self.key
            or not self.model
            or not self.url.startswith(("https://", "http://127.0.0.1:"))
        ):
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
        env = self.environment(role)

        report = role == "research" and writing_report()
        timeout = remaining(REPORT_PROCESS_SECONDS if report else 150)
        env["AX_TIMEOUT"] = str(max(1, min(REPORT_SECONDS if report else 115, timeout - 10)))
        run = subprocess.run(
            program(),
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
            dict(AX_MODEL=MODEL, AX_KEY="subscription-only", AX_URL="http://127.0.0.1:1/v1"),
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
        if (
            result.returncode
            or "logged in using chatgpt" not in (result.stderr + result.stdout).lower()
        ):
            raise ValueError("Codex ChatGPT login required")

    def environment(self, role: str) -> dict:
        return dict(
            super().environment(role), AX_CLI=str(self.cli), CODEX_HOME=str(self.account / ".codex")
        )
