"""Dispatch durable AX jobs with one coordinator and independent role workers."""

import re
import sys
import time
from dataclasses import replace

from .budget import task as role_task
from .ledger import Ledger
from .scope import offline
from .worker import ROLES, responses


def command(m, ids):
    from .design import intent

    operation = intent(m, ids)
    if operation:
        return "design", operation
    text = m.text.strip()
    target = re.match(r"^<@([A-Z0-9]+)>\s*", text)
    role = None
    if target:
        role = ids.get(target[1])
        if not role:
            return None
        text = text[target.end() :].strip()
    review = re.fullmatch(r"\[(검토|승인|반려|대체)\]\s*([0-9a-f]{12})", text)
    if review:
        return review[1], review[2]
    if text in ("[스레드 정리]", "[스레드정리]", "이 스레드를 위키에 정리해줘"):
        return "digest", ""
    if text == "[공유]":
        return "submit", ""
    if text == "[브리핑]":
        return "brief", ""
    register = re.fullmatch(r"\[등록\]\s*(.+)", text)
    if register:
        value = register[1]
        if re.fullmatch("F[A-Z0-9]{1,30}", value):
            return "file", value
        link = re.fullmatch(r"<(https://[^|>\s]+)(?:\|[^>]+)?>", value)
        return "url", link[1] if link else value
    if offline(text):
        return None
    deep = re.match(r"^\[(?:심층조사|공개조사)\]\s*(.+)", text, re.S)
    if deep:
        return "deep", deep[1]
    if role == "research" and re.search(
        r"(?:조사|리서치|벤치마킹|검색)(?:를|을)?\s*(?:해|하|부탁|진행|시작|요청|좀|$)|찾아(?:줘|봐)|(?:웹|공개).*?(?:분석해|비교해)",
        text,
    ):
        return "deep", text
    return None


def enqueue(journal, m, task):
    journal.context_scope(m)
    with journal.transaction() as db:
        if db.execute(
            "UPDATE messages SET state='queued' WHERE ts=? AND state='pending'", (m.ts,)
        ).rowcount:
            db.execute("INSERT OR REPLACE INTO jobs VALUES(?,?,?)", (m.ts, *task))
            return True
        return False


def digest(j, m, model):
    rows, _ = j.materials()
    excluded = j.withdrawn(m.ts)
    turns = [
        f"{origin}\n{body}\nAI 검토안 {answer}"
        for ts, thread, _, body, origin, draft in reversed(rows)
        for answer in ["" if ts in excluded else draft]
        if thread == m.thread and ts < m.ts
    ]
    if not turns:
        raise ValueError("empty thread")
    parts = []
    for turn in turns:
        for i in range(0, len(turn), 12000):
            span = turn[i : i + 12000]
            if not parts or len(parts[-1]) + len(span) > 16000:
                parts.append("")
            parts[-1] += "\n" + span
    if len(parts) > 12:
        raise ValueError("oversized")
    guide = "이 스레드의 목적, 의견, 명시적 결정과 미해결 질문을 출처와 함께 종합하라. AI 발언은 검토안이다.\n"
    notes = [model("secretary", guide + part) for part in parts]
    return notes[0] if len(notes) == 1 else model("secretary", guide + "\n".join(notes))


def submit(j, m, ledger):
    rows, _ = j.materials()
    for ts, thread, user, text, origin, draft in rows:
        if thread != m.thread or ts >= m.ts or not draft:
            continue
        roles = [r for r, _ in responses(draft)]
        if not roles:
            continue
        prev = replace(m, ts=ts, user=user, text=text, workspace=origin.partition("/archives/")[0])
        key = ledger.create(prev, ",".join(roles), draft)
        if ledger.get(ts)["state"] not in ("Draft", "Reviewed"):
            return "secretary", f"이미 처리한 기록 · {key}"
        return (
            "secretary",
            f"검토 대상 {key} · {origin}\n{draft[:350]}\n[검토] {key} → [승인] {key}",
        )
    raise ValueError("no previous draft")


def execute(brain, m, task, token):
    kind, arg = task
    j = brain.journal
    ledger = Ledger(j)
    if kind in ("검토", "승인", "반려", "대체"):
        try:
            state = ledger.transition(m, arg, kind)
        except ValueError:
            return (
                "secretary",
                "대상 ID와 검토 순서를 확인하세요. 검토 후 승인, 승인 후 대체가 가능합니다.",
            )
        return "secretary", f"{arg} · {state} · {m.source}"
    if kind == "submit":
        return submit(j, m, ledger)
    if kind == "brief":
        rows, _ = j.materials()
        ledger.project(rows, brain.collect(), brain.events(rows))
        return "secretary", (brain.folder / "Briefing.md").read_text()[:12000]
    if kind in ("url", "file"):
        from . import ingest

        s = (
            ingest.ingest_url(j.folder, arg)
            if kind == "url"
            else ingest.ingest_slack(j.folder, arg, token, m.channel)
        )
        return (
            "secretary",
            f"자료 등록 · {s.title[:150]} · {s.key} · 다음 위키 갱신 때 검색에 반영됩니다.",
        )
    role = "research" if kind == "deep" else "secretary"
    if kind == "deep":
        from .jobs import deep_report

        work = deep_report(brain, m)
    else:
        work = ledger.get(m.ts)
        if not work:
            with role_task(role):
                result = digest(j, m, brain.model)
            ledger.create(m, role, result)
            work = ledger.get(m.ts)
    key = work["id"]
    return (
        role,
        f"[{ROLES[role][0]} · 검토안] {work['body']}\n\n검토 ID {key} · [검토] {key} → [승인] {key}\n{m.source}",
    )


def handle(brain, m, task, post, token, upload=None):
    j = brain.journal
    j.context_scope(m)
    with j.transaction() as db:
        if not db.execute(
            "SELECT ts FROM messages WHERE ts=? AND state='queued'", (m.ts,)
        ).fetchone():
            return
    try:
        return _handle_queued(brain, m, task, post, token, upload)
    except Exception as error:
        j.hold(m, error)
        raise


def _handle_queued(brain, m, task, post, token, upload):
    j = brain.journal
    if task[0] == "design":
        from .design.design import deliver

        return deliver(brain, m, task[1], post, upload)
    stored = ""
    try:
        if task[0] == "agent" or (task[0] == "deep" and upload):
            from .jobs import deliver

            return deliver(brain, m, task, post, upload)
        role, body = execute(brain, m, task, token)
    except Exception as err:
        stage = getattr(err, "stage", type(err).__name__)
        print("작업 보류", m.ts, task[0], stage, file=sys.stderr, flush=True)
        role = "research" if task[0] == "deep" else "secretary"
        body = {
            "deep": f"조사 보류 · 웹 조사 실행 중 오류가 발생했습니다. 실행 기록 {stage}",
            "file": "파일 등록 보류 · 이 채널에 공유된 지원 파일인지 확인해 주세요.",
            "url": "등록 보류 · 공개 HTTPS 주소와 문서 형식을 확인해 주세요.",
        }.get(task[0], "작업 보류 · 스레드와 입력을 확인해 주세요.")
    else:
        # Only successful report bodies may become new evidence.
        stored = body if task[0] in ("deep", "digest") else ""
    with j.transaction() as db:
        done = db.execute(
            "UPDATE messages SET state='done',draft=? WHERE ts=? AND state='queued'", (stored, m.ts)
        ).rowcount
    if done and post:
        post(role, m, body)


def consume(brain, post, token, since, upload=None):
    from .collab.engine import Engine

    engine = Engine(brain, post, token, since, upload, handle=handle)
    try:
        while True:
            try:
                engine.tick()
            except Exception as error:
                print("작업 처리 확인 필요", type(error).__name__, file=sys.stderr, flush=True)
            time.sleep(0.3 if engine.busy else 1)
    finally:
        engine.close()
