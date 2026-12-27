"""Persist reviewed work before attempting any irreversible Slack delivery."""

import json
import re
import sys
from dataclasses import asdict

from .deliverables import render
from .ledger import Ledger
from .providers import Provider
from .runtime import RunTrace, run
from .scope import formats, no_files, public_topic
from .worker import ROLES, excerpt, section, without_heading


def _perform(brain, m, choice):

    model = Provider(brain.model, m)
    topic = public_topic(brain.journal, m) if choice["web"] else ""
    roles = choice["roles"]
    primary = "research" if "research" in roles else roles[0]
    results = {}
    for role in roles:
        trace = RunTrace()
        try:
            if choice["web"] and not topic and role == primary:
                results[role] = dict(error="MissingPublicSubject")
                continue
            result = run(brain, m, role, model, topic=topic if role == primary else "", trace=trace)
            results[role] = asdict(result)
        except Exception as error:
            trace.record(error)
            results[role] = dict(
                error=getattr(error, "stage", type(error).__name__), actions=trace.actions
            )
        if trace.issues:
            results[role]["issues"] = trace.issues
            for issue in trace.issues:
                print(
                    "실행 진단",
                    m.ts,
                    role,
                    issue["stage"],
                    issue["error"],
                    file=sys.stderr,
                    flush=True,
                )
    return results


def _save(j, m, results):
    with j.transaction() as db:
        db.execute(
            "INSERT OR IGNORE INTO runs VALUES(?,?,'prepared')",
            (m.ts, json.dumps(results, ensure_ascii=False)),
        )


def prepared(j, m):
    with j.transaction() as db:
        row = db.execute("SELECT results FROM runs WHERE ts=?", (m.ts,)).fetchone()
        return json.loads(row[0]) if row else None


def deep_report(brain, m):
    from .attention import Context
    from .budget import task as role_task
    from .inquiry import run as research

    j = brain.journal
    ledger = Ledger(j)
    existing = ledger.get(m.ts)
    if existing:
        return existing
    with role_task("research"):
        report = research(public_topic(j, m), Context(brain, m, "research").initial(), brain.model)
    ledger.create(m, "research", report)
    return ledger.get(m.ts)


def _prepare(brain, m, task):
    j = brain.journal
    if task[0] == "agent":
        choice = json.loads(task[1])
        results = prepared(j, m)
        if not results:
            results = _perform(brain, m, choice)
            _save(j, m, results)
        return results, choice["formats"]

    body = deep_report(brain, m)["body"]
    results = {"research": dict(body=body, patch="")}
    _save(j, m, results)
    return results, formats(m.text)


def _overview(body, key):
    preview = excerpt(body.split("\n\n# 심층 조사 ·", 1)[0], 1450)
    return f"{preview}\n\n검토 ID {key} · [검토] {key} → [승인] {key}"


def _summary(m, results, key, issue):
    synthesis = results.get("secretary", {}).get("synthesis")
    if not synthesis:
        return ""
    text = without_heading("secretary", synthesis)
    source = re.escape(m.source)
    text = re.sub(
        rf"(?:[ \t]+[|·][ \t]*)?(?:\[[^\]\n]*\]\({source}\)|(?<!\S){source}(?=\s|$))", "", text
    ).strip()
    lines = ["**협업 결과**", excerpt(text, 3200)]
    if results["secretary"].get("caution"):
        lines.append(results["secretary"]["caution"])
    pending = [ROLES[r][0] for r, result in results.items() if result.get("error")]
    if pending:
        lines.append("보류 · " + " · ".join(pending))
    if issue:
        lines.append(issue)
    lines.append(f"[원 요청]({m.source}) · 검토 ID {key}")
    return "\n".join(lines)


def _persist(j, m, results, formats, expected="queued"):

    sections = {r: section(r, v["body"], m.source) for r, v in results.items() if "body" in v}
    body = "\n\n".join(sections.values())
    key = ""
    paths = []
    issue = ""
    if sections:
        key = Ledger(j).create(m, ",".join(sections), body)
        delta = results.get("engineering", {}).get("patch", "")
        if not formats and len(body) > 3400:
            formats = ["md"]
        if (formats or delta) and not no_files(m.text):
            try:
                paths = render(
                    j.folder,
                    key,
                    "Academy-AX · " + " / ".join(ROLES[r][0] for r in sections),
                    body,
                    formats,
                    delta,
                )
            except Exception as error:
                issue = "파일 생성 보류 · 원문은 팀 검토 기록에 저장했습니다."
                print(m.ts, type(error).__name__, issue, file=sys.stderr, flush=True)
    with j.transaction() as db:
        done = db.execute(
            "UPDATE messages SET state='done',draft=? WHERE ts=? AND state=?",
            (body, m.ts, expected),
        ).rowcount
        if done:
            db.execute("UPDATE runs SET delivery='claimed' WHERE ts=?", (m.ts,))
    return done, sections, key, paths, issue


def publish_results(j, m, choice, results, post, upload):
    """Freeze a result before any irreversible operation. Stop wins until this point."""
    with j.transaction() as db:
        db.execute("BEGIN IMMEDIATE")
        if not db.execute(
            "SELECT 1 FROM messages WHERE ts=? AND state='queued'", (m.ts,)
        ).fetchone():
            return
        if choice.get("quick"):
            body = "\n\n".join(
                section(r, v["body"], m.source) for r, v in results.items() if "body" in v
            )
            db.execute("UPDATE messages SET state='done',draft=? WHERE ts=?", (body, m.ts))
        else:
            db.execute(
                "INSERT OR IGNORE INTO runs VALUES(?,?,'prepared')",
                (m.ts, json.dumps(results, ensure_ascii=False)),
            )
    if choice.get("quick"):
        from .worker import HOLD_NOTICE

        if post:
            for role, result in results.items():
                text = section(role, result["body"], m.source) if "body" in result else HOLD_NOTICE
                try:
                    post(role, m, text)
                except Exception:
                    print(m.ts, role, "전송 확인 필요", file=sys.stderr, flush=True)
        return
    results = prepared(j, m)
    done, sections, key, paths, issue = _persist(j, m, results, choice["formats"])
    if done:
        _deliver_prepared(j, m, results, sections, key, paths, issue, post, upload)


def deliver(brain, m, task, post, upload):
    j = brain.journal
    results, formats = _prepare(brain, m, task)
    done, sections, key, paths, issue = _persist(j, m, results, formats)
    if not done:
        return
    _deliver_prepared(j, m, results, sections, key, paths, issue, post, upload)


def _deliver_prepared(j, m, results, sections, key, paths, issue, post, upload):
    status = "local"
    if post:
        status = "posted"
        if paths:
            try:
                upload(m, paths)
                issue = "첨부 · " + ", ".join(p.suffix[1:] for p in paths)
            except Exception as error:
                status = "upload_uncertain"
                issue = "파일 전송 확인 필요 · 로컬 원문은 보존했습니다. 자동 재전송하지 않습니다."
                print(m.ts, type(error).__name__, issue, file=sys.stderr, flush=True)
        elif issue:
            status = "render_failed"
        summary = _summary(m, results, key, issue)
        for role in ["secretary"] if summary else results:
            if summary:
                body = summary
            elif role in sections:
                body = sections[role]
                if paths or len(body) > 12000:
                    body = _overview(body, key)
                else:
                    body += f"\n검토 ID {key}"
                if issue:
                    body += "\n" + issue
            else:
                error = results[role].get("error")
                issues = results[role].get("issues", [])
                if issues and issues[-1]["stage"] == "sandbox.prepare":
                    error = "SandboxPreparation"
                body = {
                    "SandboxPreparation": "작업 보류 · 격리 사본 준비에 실패해 요청한 명령을 실행하지 않았습니다.",
                    "WebTimeout": "웹 조사 시간 한도를 초과했습니다. 요청은 기록돼 있습니다.",
                    "WebExecution": "웹 조사 도구가 응답을 완료하지 못했습니다. 웹 실행 단계에서 중단됐습니다.",
                    "MissingPublicSubject": "공개 검색 주제를 찾지 못했습니다. 이 스레드에 조사할 공개 주제를 직접 적어 주세요.",
                    "TimeoutError": "시간 예산에 도달했습니다. 조사 범위를 줄이거나 업무를 분리해 주세요.",
                    "TimeoutExpired": "외부 도구 응답 시간이 초과됐습니다. 완료 여부를 확인하지 못했습니다.",
                }.get(
                    error,
                    "작업 보류 · 모델 응답, 도구 실행 또는 근거 검증에 실패했습니다. 진행 상태는 비서의 작업 기록에 남겼습니다.",
                )
            try:
                post(role, m, body)
            except Exception:
                status = "post_uncertain"
                print(m.ts, role, status, file=sys.stderr, flush=True)
    with j.transaction() as db:
        db.execute("UPDATE runs SET delivery=? WHERE ts=?", (status, m.ts))


def recover_research(brain, m, result, post, upload):
    """Only a local operator may complete an already acknowledged failed research request."""
    j = brain.journal
    j.context_scope(m)
    if not result.body.strip() or result.patch or "web" not in result.actions:
        raise ValueError("missing research")
    results = {"research": asdict(result)}
    with j.transaction() as db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute(
            """SELECT m.ts,thread,author,body,source,arg,results FROM messages m
            JOIN jobs USING(ts) JOIN runs USING(ts)
            WHERE m.ts=? AND state='done' AND draft='' AND kind='agent' AND delivery='posted'
            AND NOT EXISTS(SELECT 1 FROM products p WHERE p.ts=m.ts)""",
            (m.ts,),
        ).fetchone()
        if not row or j.message(row) != m:
            return False
        previous = json.loads(row["results"])
        choice = json.loads(row["arg"])
        if (
            choice["roles"] != ["research"]
            or not choice.get("web")
            or set(previous) != {"research"}
            or not previous["research"].get("error")
        ):
            return False
        results["research"]["previous_error"] = previous["research"]["error"]
        db.execute("UPDATE messages SET state='recovering' WHERE ts=?", (m.ts,))
        db.execute(
            "UPDATE runs SET results=?,delivery='prepared' WHERE ts=?",
            (json.dumps(results, ensure_ascii=False), m.ts),
        )
    done, sections, key, paths, issue = _persist(
        j, m, results, choice["formats"], expected="recovering"
    )
    if done:
        _deliver_prepared(j, m, results, sections, key, paths, issue, post, upload)
        j.export()
    return bool(done)
