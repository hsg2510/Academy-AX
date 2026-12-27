"""Local entry point. Only listen connects to Slack. Only listen --publish writes."""

import argparse
import fcntl
import getpass
import json
import os
import sys
import threading
import time
from pathlib import Path
from uuid import uuid4

from .brain import Brain
from .budget import task as role_task
from .commands import add_parsers, operate
from .contracts import Message
from .dispatch import dispatch
from .journal import Journal
from .model import Subscription
from .profiles import initialize
from .research import brave, report
from .settings import CHANNEL, REPO, ROOT, STATE, TEAM
from .slack import backfill
from .slack.fleet import start
from .work import consume
from .worker import ROLES, eligible

CREDENTIALS = ROOT / "slack.json"
KEYS = ["AX_SECRETARY_APP", *["AX_" + r.upper() + "_BOT" for r in ROLES]]


def configure():
    values = {}
    for key in KEYS:
        value = getpass.getpass(key + " > ").strip()
        if not value.startswith("xapp-" if key.endswith("APP") else "xoxb-"):
            raise ValueError("토큰 형식을 확인하세요.")
        values[key] = value
    stage = ROOT / (uuid4().hex + ".tmp")
    stage.write_text(json.dumps(values))
    stage.replace(CREDENTIALS)


def listen(journal, model, publish):
    if not CREDENTIALS.is_file() or CREDENTIALS.is_symlink() or CREDENTIALS.stat().st_mode & 0o077:
        raise ValueError("팀 토큰을 configure로 설정하세요.")
    with (STATE / "listener.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        brain = Brain(journal, model)
        since = time.time() if publish else None
        settings = json.loads(CREDENTIALS.read_text())
        fleet = start(journal.receive, settings)
        threading.Thread(
            target=consume,
            args=(brain, fleet.post, settings["AX_SECRETARY_BOT"], since, fleet.upload),
            daemon=True,
        ).start()
        print("스레드 발송 활성" if publish else "초안 모드", flush=True)
        try:
            while True:
                m = journal.pending()
                if not m:
                    time.sleep(1)
                    continue
                journal.sync(REPO)
                try:
                    dispatch(
                        brain,
                        m,
                        fleet.identities,
                        fleet.post if eligible(m, since) else None,
                        defer=True,
                    )
                except Exception as error:
                    print(
                        m.ts,
                        type(error).__name__,
                        "실패 또는 발송 불명. 스레드 확인 필요",
                        file=sys.stderr,
                    )
                journal.export()
        finally:
            fleet.close()


def ask(journal, model, role, question):
    if not question.strip():
        raise ValueError("질문을 입력하세요.")
    m = Message(TEAM, CHANNEL, "9999999999.999999", "", "local", question)
    from .providers import Provider
    from .runtime import run

    print(run(Brain(journal, model), m, role, Provider(model, m)).body)


def parse():
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="action", required=True)
    add_parsers(commands)
    for name in ["sync", "retry", "configure", "import", "setup"]:
        commands.add_parser(name)
    commands.add_parser("listen").add_argument("--publish", action="store_true")
    commands.add_parser("research").add_argument("queries", nargs="+")
    request = commands.add_parser("ask")
    request.add_argument("--role", choices=ROLES, default="secretary")
    request.add_argument("question")
    return parser.parse_args()


def main():
    os.umask(0o077)
    args = parse()
    initialize(STATE)
    journal = Journal(STATE, TEAM, CHANNEL)
    journal.sync(REPO)
    if args.action == "setup":
        from .setup import setup

        return setup(KEYS, CREDENTIALS)
    if args.action == "configure":
        return configure()
    if args.action == "import":
        print(backfill(json.load(sys.stdin), TEAM, CHANNEL, journal.archive))
    if args.action == "retry":
        journal.retry()
    if args.action not in ("ask", "listen", "research"):
        result = operate(journal, args)
        print(result if isinstance(result, str) else json.dumps(result, ensure_ascii=False))
        return
    model = Subscription(STATE, Path.home())
    if args.action == "listen":
        return listen(journal, model, args.publish)
    if args.action == "ask":
        return ask(journal, model, args.role, args.question)
    with role_task("research"):
        draft = report(args.queries, lambda q: brave(q, os.environ["BRAVE_API_KEY"]), model)
    target = journal.export() / ("research-" + uuid4().hex + ".md")
    target.write_text(draft)
    print(target)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Exception as exc:
        sys.exit(
            f"{type(exc).__name__} · 팀 실행 실패. 로그인, 앱 토큰, 채널 참여와 입력값을 확인하세요."
        )
