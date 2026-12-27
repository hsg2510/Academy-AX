"""Hermes owns conversation state and tool dispatch inside a dedicated role home."""

import json
import os
import subprocess
import sys
import time
from multiprocessing.connection import Connection
from uuid import uuid4

from .codex import MODEL, complete
from .session import receive, send

FIELDS = {
    "search": ["query"],
    "read": ["key", "offset"],
    "app": ["name", "query"],
    "shell": ["command"],
    "delegate": ["role", "query"],
    "web": [],
    "open": ["url"],
}


def _completion(content, calls=None):
    from openai.types.chat import ChatCompletion

    return ChatCompletion(
        id="chatcmpl-academy",
        model=os.environ.get("AX_MODEL", MODEL),
        created=int(time.time()),
        object="chat.completion",
        choices=[
            dict(
                index=0,
                finish_reason="tool_calls" if calls else "stop",
                message=dict(role="assistant", content=content, tool_calls=calls),
            )
        ],
    )


def subscription(request, **kwargs):
    env = os.environ
    try:
        text = complete(
            env, json.dumps(request["messages"], ensure_ascii=False), float(env["AX_TIMEOUT"])
        )
    except subprocess.TimeoutExpired:
        raise SystemExit(124) from None
    except RuntimeError:
        raise SystemExit("Codex failure") from None
    return _completion(text)


class Workflow:
    def __init__(self, channel):
        self.channel = channel

    def ask(self, kind, value):
        send(self.channel, [kind, value])
        return receive(self.channel)

    def generate(self, request, **kwargs):
        data = self.ask("model", request["messages"])
        action = data.pop("action")
        if action == "finish":
            return _completion(data["answer"])
        plan = data.pop("plan", None)
        call = dict(name="ax_" + action, arguments=json.dumps(data, ensure_ascii=False))
        return _completion(plan, [dict(id="call_" + uuid4().hex, type="function", function=call)])

    def register(self, plugin):
        names = set()
        for action, fields in FIELDS.items():
            name = "ax_" + action
            schema = dict(
                name=name,
                description="Submit a scoped " + action + " request to the AX supervisor",
                parameters=dict(
                    type="object",
                    properties={
                        k: dict(type="integer" if k == "offset" else "string") for k in fields
                    },
                    required=[k for k in fields if k != "offset"],
                    additionalProperties=False,
                ),
            )

            def execute(args, kind=action, **kwargs):
                return self.ask("tool", dict(action=kind, **args))

            if not plugin.register_tool(name, "academy_ax", schema, execute):
                raise RuntimeError("AX capability collision")
            names.add(name)
        return names


def _agent(work):
    from run_agent import AIAgent
    from hermes_cli.plugins import PluginContext, PluginManifest, get_plugin_manager

    env = os.environ
    plugin = PluginContext(PluginManifest(name="academy-ax"), get_plugin_manager())
    allowed = work.register(plugin) if work else set()
    if work or "AX_CLI" in env:
        plugin.register_middleware("llm_execution", work.generate if work else subscription)
    credentials = dict()
    credentials["api_key"] = env.get("AX_KEY", "local")
    agent = AIAgent(
        provider="custom",
        api_mode="chat_completions",
        model=env.get("AX_MODEL", MODEL),
        **credentials,
        base_url=env.get("AX_URL", "http://127.0.0.1:1/v1"),
        enabled_toolsets=["academy_ax"] if work else [],
        max_iterations=12 if work else 2,
        quiet_mode=True,
        skip_context_files=True,
        load_soul_identity=True,
        skip_memory=True,
        skip_background_review=True,
        ephemeral_system_prompt=_skill() if work else None,
    )
    check_tools(agent.tools, allowed)
    return agent


def check_tools(tools, allowed):
    if len(tools) != len(allowed) or {t["function"]["name"] for t in tools} != allowed:
        raise RuntimeError("unexpected tool exposure")


def _skill():
    from agent.skill_commands import build_preloaded_skills_prompt

    text, names, missing = build_preloaded_skills_prompt(["ax-work"])
    if names != ["ax-work"] or missing or not text:
        raise RuntimeError("missing AX skill")
    return text


def _run(prompt, work=None):
    result = _agent(work).run_conversation(prompt)
    if result.get("failed") or result.get("error") or not result.get("final_response"):
        raise RuntimeError("model failure")
    return result["final_response"]


def main():
    if "AX_CHANNEL" in os.environ:
        with Connection(int(os.environ["AX_CHANNEL"])) as channel:
            send(channel, ["answer", _run(receive(channel), Workflow(channel))])
    else:
        print(json.dumps(_run(sys.stdin.read())))
