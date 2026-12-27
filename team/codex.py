"""One allowlist for both subscription transports. Only public research opts into web."""

import subprocess

MODEL = "gpt-6.3-astra"


def command(binary, *, research=False, model=MODEL):
    mode = "live" if research else "disabled"
    return [
        str(binary),
        "exec",
        *(["--json"] if research else []),
        "--ignore-user-config",
        "--ephemeral",
        "--skip-git-repo-check",
        "--model",
        model,
        "--sandbox",
        "read-only",
        "--disable",
        "shell_tool",
        "--disable",
        "unified_exec",
        "--disable",
        "apps",
        "-c",
        f'web_search="{mode}"',
        "-c",
        'model_provider="openai"',
        "-c",
        'forced_login_method="chatgpt"',
        "-c",
        'model_reasoning_effort="medium"',
        "-",
    ]


def complete(env, prompt, timeout):
    result = subprocess.run(
        command(env["AX_CLI"], model=env["AX_MODEL"]),
        input="Follow the Hermes task. Return only the requested format.\n" + prompt,
        env={k: env[k] for k in ("HOME", "PATH", "CODEX_HOME", "LANG")},
        cwd=env["HOME"],
        text=True,
        capture_output=True,
        timeout=timeout,
    )
    if result.returncode or not result.stdout.strip():
        raise RuntimeError("Codex failure")
    return result.stdout.strip()
