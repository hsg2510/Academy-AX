"""One Figma board per Slack thread. No unrestricted tool is exposed to models."""

import json
import re
import sys

from ..budget import task
from ..deliverables import design_preview
from ..ledger import Ledger
from ..scope import no_files
from ..settings import CHANNEL, TEAM
from ..worker import section
from . import prototype
from .client import FigmaQuota, connect
from .flow import validate_flow
from .history import History
from .planner import plan, rationale
from .render import validate, verify

ERRORS = {
    "library": "디자인 시스템 등록 상태와 전용 파일을 확인해 주세요.",
    "scope": "이 스레드의 관리 화면을 확인하세요. 새 디자인은 새 스레드에서, 수정은 기존 스레드에서 요청해 주세요.",
    "planning": "UX 화면 구성을 완성하지 못했습니다. 참조 글과 요청 범위를 확인해 주세요.",
    "connecting": "Figma 연결을 확인하지 못했습니다. 전용 계정의 로그인과 파일 권한을 확인해 주세요.",
    "conflict": "기존 프레임 또는 연결 파일이 변경돼 수정을 중단했습니다. 원본은 유지됩니다.",
    "writing": "Figma 쓰기 결과가 불명확합니다. 중복 생성을 막기 위해 자동 재실행하지 않습니다.",
    "checking": "작성한 프레임의 구조와 배치를 검증하지 못했습니다. 링크 공유를 보류합니다.",
    "capturing": "Figma 미리보기를 검증하지 못했습니다. 링크 공유를 보류합니다.",
    "saving": "검증 기록을 저장하지 못했습니다. 재실행 전 작업 상태 확인이 필요합니다.",
}


def status(journal):
    from .client import bound_file

    recent = History(journal).recent()
    try:
        with connect() as canvas:
            return dict(file=canvas.key, session=True, latest=recent)
    except FigmaQuota:
        return dict(file=bound_file(), session=False, issue="FigmaQuota", latest=recent)


def _draw(canvas, history, m, version, previous, tree):
    history.stage(m, "writing", file=canvas.key, version=version)
    node = canvas.write(tree, previous, f"AX UX · v{version} · {m.ts}")
    history.stage(m, "checking", node=node)
    snapshot = canvas.read(node)
    verify(tree, snapshot, node)
    history.stage(m, "capturing")
    png = canvas.capture(node, snapshot)
    if canvas.read(node) != snapshot:
        raise ValueError("canvas changed during capture")
    history.stage(m, "saving")
    return dict(tree=tree, node=node, snapshot=snapshot), png


def _build(brain, m, operation, hist, prepared=None):
    hist.stage(m, "scope")
    version, previous, bound = hist.previous(m, operation)
    hist.stage(m, "planning")
    with task("ux"):
        raw = prepared[0] if prepared else plan(brain, m, previous)
        tree = validate_flow(raw) if "screens" in raw else validate(raw)
        memo = ""
        if prepared:
            memo = prepared[1]
        elif brain.model:
            try:
                memo = rationale(brain, m, tree)
            except Exception as err:
                print("UX 메모 생략", m.ts, type(err).__name__, file=sys.stderr, flush=True)
        hist.stage(m, "connecting")
        with connect() as canvas:
            if previous:
                hist.stage(m, "conflict")
                if bound != canvas.key:
                    raise ValueError("file changed")
                before = (
                    prototype.read(canvas, previous["ids"])
                    if "ids" in previous
                    else canvas.read(previous["node"])
                )
                if before != previous["snapshot"]:
                    raise ValueError("previous frame changed")
            draw = prototype.draw if "screens" in tree else _draw
            data, png = draw(canvas, hist, m, version, previous, tree)
        url = f"https://www.figma.com/design/{canvas.key}?node-id=" + data["node"].replace(":", "-")
        if "ids" in data:
            ids = data["ids"]
            if len(ids) > 1:
                url += "\n" + prototype.player(canvas.key, ids[0])
                memo = f"{len(ids)}개 화면 · 클릭 이동 및 복귀 경로 검증 완료\n" + memo
            memo = "공용 디자인 시스템 적용\n" + memo
        result = f"AX UX · Figma v{version} · 편집 가능한 디자인\n{url}\n\n{memo}\n\n레이어·문구·배치와 미리보기 검증 완료"
        if previous:
            result += " · 이전 버전 보존"
    hist.stage(
        m,
        "verified",
        file=canvas.key,
        version=version,
        node=data["node"],
        data=json.dumps(data, ensure_ascii=False),
    )
    return result, png


def _record(j, m, body):
    with j.transaction() as db:
        return db.execute(
            "UPDATE messages SET state='done', draft=? WHERE ts=? AND state='queued'", (body, m.ts)
        ).rowcount


def _publish(hist, m, body, paths, post, upload):
    hist.delivery(m, "claimed")
    state = "posted"
    if paths and upload:
        try:
            upload(m, paths)
        except Exception:
            state = "upload_uncertain"
            body += "\n미리보기 전송 여부를 확인해 주세요. 자동 재전송하지 않습니다."
    try:
        post("ux", m, body)
    except Exception:
        state = "post_uncertain"
    hist.delivery(m, state)
    return state


def _failure(hist, m, error):
    with hist.j.transaction() as db:
        phase = db.execute("SELECT phase FROM designs WHERE ts=?", (m.ts,)).fetchone()[0]
    hist.stage(m, phase, error=type(error).__name__)
    print("UX Figma", m.ts, phase, type(error).__name__, file=sys.stderr, flush=True)
    if isinstance(error, FigmaQuota):
        return f"AX UX · Figma MCP 호출 한도에 도달했습니다. 작업 단계 {phase} · ID {m.ts}\n자동으로 다시 쓰거나 검증되지 않은 링크를 보내지 않습니다."
    return "AX UX · " + ERRORS.get(phase, "작업 상태 확인이 필요합니다.") + "\n작업 ID " + m.ts


def _prepare(brain, m, op, hist, prepared):
    try:
        body, png = _build(brain, m, op, hist, prepared)
    except Exception as err:
        return _failure(hist, m, err), [], False
    key = Ledger(hist.j).create(m, "ux", body)
    paths = []
    if not no_files(m.text):
        try:
            paths = design_preview(hist.j.folder, key, png)
        except Exception:
            body += "\n미리보기 첨부 생성에 실패했습니다."
    return body, paths, True


def deliver(brain, m, operation, post, upload):
    j = brain.journal
    if (
        not post
        or (m.team, m.channel) != (TEAM, CHANNEL)
        or operation not in ("create", "edit")
        or not re.fullmatch("[UW][A-Z0-9]+", m.user)
    ):
        _record(j, m, "")
        return
    hist = History(j)
    if not hist.claim(m):
        _record(j, m, "")
        return
    body, paths, ok = _prepare(brain, m, operation, hist, None)
    if _record(j, m, section("ux", body, m.source) if ok else ""):
        return _publish(hist, m, body, paths, post, upload)
