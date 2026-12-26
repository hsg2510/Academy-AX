"""One isolated Hermes turn. Only typed AX requests may leave this process."""

import json
import os
import sys
from pathlib import Path


def subscription(request, **kwargs):
    import subprocess
    import time

    from openai.types.chat import ChatCompletion

    env = os.environ
    cmd = [
        env["AX_CLI"],
        "exec",
        "--ignore-user-config",
        "--ephemeral",
        "--skip-git-repo-check",
        "--model",
        env["AX_MODEL"],
        "--sandbox",
        "read-only",
        "--disable",
        "shell_tool",
        "--disable",
        "unified_exec",
        "--disable",
        "apps",
        "-c",
        'web_search="disabled"',
        "-c",
        'model_provider="openai"',
        "-c",
        'forced_login_method="chatgpt"',
        "-c",
        'model_reasoning_effort="medium"',
        "-",
    ]
    prompt = "Follow the Hermes task. Return only the requested format.\n"
    if env.get("AX_ACTIONS"):
        prompt += "Choose a tool by returning one JSON action object. The AX supervisor executes it and supplies observations. Never simulate results.\n"
    try:
        result = subprocess.run(
            cmd,
            input=prompt + json.dumps(request["messages"], ensure_ascii=False),
            env={k: env[k] for k in ("HOME", "PATH", "CODEX_HOME", "LANG")},
            text=True,
            capture_output=True,
            timeout=float(env.get("AX_TIMEOUT", "115")),
        )
    except subprocess.TimeoutExpired:
        # A provider retry would outlive the supervisor and leave an orphaned CLI.
        raise SystemExit(124) from None
    if result.returncode or not result.stdout.strip():
        raise SystemExit("Codex failure")
    return ChatCompletion(
        id="chatcmpl-academy",
        model=env["AX_MODEL"],
        created=int(time.time()),
        object="chat.completion",
        choices=[
            dict(
                index=0,
                finish_reason="stop",
                message=dict(role="assistant", content=result.stdout.strip()),
            )
        ],
    )


FIELDS = {
    "search": ["query"],
    "read": ["key", "offset"],
    "app": ["name", "query"],
    "shell": ["command"],
    "delegate": ["role", "query"],
    "web": [],
    "open": ["url"],
}


def register(plugin):
    """Hermes validates named capabilities. JSON over stdout is the supervisor transport."""
    names = set()
    for action, fields in FIELDS.items():
        name = "ax_" + action
        schema = dict(
            name=name,
            description="Submit a scoped " + action + " request to the AX supervisor",
            parameters=dict(
                type="object",
                properties={k: dict(type="integer" if k == "offset" else "string") for k in fields},
                required=[k for k in fields if k != "offset"],
                additionalProperties=False,
            ),
        )

        def send(args, kind=action):
            return json.dumps(dict(action=kind, **args), ensure_ascii=False)

        if not plugin.register_tool(name, "academy_ax", schema, send):
            raise RuntimeError("AX capability collision")
        names.add(name)
    return names


def request(text, names):
    import re

    from tools.registry import registry

    data = json.loads(re.sub(r"^\s*```(?:json)?\s*|\s*```\s*$", "", text))
    action = data["action"]
    if action == "finish":
        return json.dumps(data, ensure_ascii=False)
    name = "ax_" + action
    if name not in names:
        raise ValueError("invalid capability")
    args = {k: data[k] for k in FIELDS[action] if k in data}
    value = registry.dispatch(name, args)
    result = json.loads(value) if isinstance(value, str) else value
    if result.get("action") != action:
        raise ValueError("invalid arguments")
    result["plan"] = str(data.get("plan", ""))[:240]
    return json.dumps(result, ensure_ascii=False)


def main():
    from run_agent import AIAgent

    env = os.environ
    allowed = set()
    if "AX_CLI" in env:
        from hermes_cli.plugins import PluginContext, PluginManifest, get_plugin_manager

        plugin = PluginContext(PluginManifest(name="academy-ax"), get_plugin_manager())
        if env.get("AX_ACTIONS"):
            allowed = register(plugin)
        plugin.register_middleware("llm_execution", subscription)
    agent = AIAgent(
        provider="custom",
        api_mode="chat_completions",
        model=env["AX_MODEL"],
        api_key=env["AX_KEY"],
        base_url=env["AX_URL"],
        enabled_toolsets=["academy_ax"] if allowed else [],
        max_iterations=2,
        quiet_mode=True,
        skip_context_files=True,
        skip_memory=True,
        skip_background_review=True,
        ephemeral_system_prompt=(Path(env["HERMES_HOME"]) / "SOUL.md").read_text(),
    )
    if allowed:
        from tools.schemas import get_tool_definitions

        agent.tools = get_tool_definitions(
            enabled_toolsets=["academy_ax"], quiet_mode=True, skip_tool_search_assembly=True
        )
    if {t["function"]["name"] for t in agent.tools} != allowed:
        raise RuntimeError(
            "unexpected tool exposure " + str([t["function"]["name"] for t in agent.tools])
        )
    result = agent.run_conversation(sys.stdin.read())
    if result.get("failed") or result.get("error") or not result.get("final_response"):
        raise RuntimeError("model failure")
    text = result["final_response"]
    print(json.dumps(request(text, allowed) if allowed else text))


if __name__ == "__main__":
    main()
