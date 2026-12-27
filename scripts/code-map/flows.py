"""Attach additional entry points to business flows. Never infer calls from labels."""

import ast
from collections import defaultdict
from pathlib import PurePosixPath


# Specific responsibilities win over package defaults. The last column names
# the existing step to use when no direct call edge supports a closer parent.
AREAS = (
    ("__main__.ask", "runtime", "로컬 질문 실행", "runtime.run"),
    ("__main__.configure setup", "dispatch", "Slack 인증 설정", "__main__.listen"),
    ("__main__ commands.add_parsers", "dispatch", "실행 명령 해석", "__main__.listen"),
    ("slack.backfill journal.Journal.archive", "dispatch", "과거 메시지 복원", "journal.Journal.receive"),
    ("slack", "dispatch", "봇 연결과 종료", "slack.fleet.start"),
    ("contracts journal.Journal.message", "dispatch", "메시지 원문 복원", "slack._message"),
    ("journal.Journal.retry", "queue", "보류 작업 재시도", "journal.Journal.hold"),
    ("journal.Journal.transaction", "queue", "대기열 일괄 기록", "work.enqueue"),
    ("journal.Journal.withdrawn ledger worker", "review", "검토안 추적과 철회", "ledger.Ledger.transition"),
    ("journal.Journal.sync journal.Journal.folder", "wiki", "자료 폴더 동기화", "brain.Brain.collect"),
    ("journal", "dispatch", "대화 맥락과 출처 구성", "dispatch.history"),
    ("budget.writing_report", "deep", "조사 보고서 작성 시간", "budget.writing"),
    ("budget", "runtime", "실행 시간 제한", "budget.task"),
    ("runtime.RunTrace.record", "runtime", "실행 오류 기록", "runtime._drive"),
    ("runtime.shared", "runtime", "공유 맥락 정리", "attention.Context.initial"),
    ("attention.Context.app attention.Context.read", "guards", "허용된 자료 읽기", "attention.Context.search"),
    ("attention", "runtime", "참고 자료 정렬과 분할", "attention.Context.initial"),
    ("session", "session", "대화 메시지 송수신", "session._serve"),
    ("profiles", "roles", "역할 환경 초기화", "profiles.install_role"),
    ("model invoke.subscription", "provider", "모델별 실행 환경", "model.Hermes.__call__"),
    ("sandbox.source", "validation", "복사 대상과 경로 검증", "sandbox.source._walk"),
    ("sandbox", "sandbox", "실행 결과 수집과 종료", "sandbox.Sandbox.run"),
    ("scope.offline", "research", "외부 조사 허용 여부", "scope.public_topic"),
    ("scope deliverables.presentation", "delivery", "보고서 형식과 첨부 선택", "deliverables.render"),
    ("deliverables.design_preview", "figma", "디자인 미리보기 저장", "design.design._publish"),
    ("deliverables", "delivery", "산출물 변환과 전송", "deliverables.render"),
    ("inputs commands.sync_github", "wiki", "외부 자료 동기화", "brain.Brain.collect"),
    ("ingest.extract", "ingest", "문서 본문 추출", "ingest.extract.extract"),
    ("ingest.store", "ingest", "등록 자료 무결성 점검", "ingest.store.save"),
    ("ingest", "ingest", "파일 등록", "work.execute"),
    ("archive", "wiki", "지식 변경 이력과 복원", "archive.Versions.save"),
    ("wiki.timeline wiki.Wiki.decisions", "decisions", "시점별 결정과 과제 정리", "wiki.timeline.summary"),
    ("wiki.notes.fingerprint wiki.notes.digest wiki.notes.batches", "wiki", "변경된 원문 선별", "wiki.notes.collect"),
    ("wiki", "wiki", "노트 생성과 연결", "wiki.Wiki.build"),
    ("vault.manual vault.collect", "wiki", "수동 작성 자료 수집", "brain.Brain.collect"),
    ("vault", "wiki", "지식 저장소 반영과 점검", "brain.Brain.refresh"),
    ("work.digest", "wiki", "스레드 요약", "brain.Brain.collect"),
    ("brain.Brain.record commands.maintain", "wiki", "갱신 기록과 상태 점검", "commands.refresh"),
    ("retrieval.benchmark", "search", "검색 품질 측정", "retrieval.Search.query"),
    ("retrieval.terms", "search", "검색어 확장과 순위 계산", "retrieval.Search._rankings"),
    ("retrieval", "search", "색인과 임베딩 조회", "retrieval.Search.query"),
    ("research", "research", "공개 근거 수집과 보고", "inquiry.run"),
    ("jobs.recover_research", "deep", "조사 결과 복구", "jobs.deep_report"),
    ("design.client.Canvas design.client.preview", "figma", "작성 화면 확인", "design.client.Canvas.write"),
    ("design.client", "figma", "Figma 파일 연결과 도구 통신", "design.client.Canvas.write"),
    ("design.design.status design.history.History.recent", "uxrecovery", "작업 상태와 복구 이력", "design.recovery.prepare"),
    ("design.history", "figma", "작성 단계 기록", "design.history.History.claim"),
    ("design.library", "prototype", "컴포넌트 준비와 검증", "design.library.load"),
    ("design.flow", "prototype", "화면 흐름 변환", "design.flow.validate_flow"),
    ("design.render", "figma", "화면 구조 검증과 렌더링", "design.render.verify"),
    ("design.planner", "figma", "화면 설계와 근거 작성", "design.design._build"),
    ("recovery", "preview", "복원 자료 점검", "recovery._check"),
)


def aliases(path, tree):
    """Resolve module-level, explicit imports against the team package."""
    package = PurePosixPath(path).parts[:-1]
    names = {}
    for statement in tree.body:
        if isinstance(statement, ast.ImportFrom):
            depth = statement.level
            root = package[:len(package) - depth + 1] if depth else ()
            base = ".".join((*root, statement.module or "")).rstrip(".")
            for item in statement.names:
                names[item.asname or item.name] = base + "." + item.name
        elif isinstance(statement, ast.Import):
            for item in statement.names:
                name = item.name.split(".")[0]
                names[item.asname or name] = item.name if item.asname else name
    return names


def imported_calls(tree, names):
    """Yield only explicitly named calls inside the nearest function."""
    def visit(node, owner):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            owner = node.lineno
        elif isinstance(node, (ast.ClassDef, ast.Lambda)):
            owner = None
        elif owner and isinstance(node, ast.Call):
            fn = node.func
            attrs = []
            while isinstance(fn, ast.Attribute):
                attrs.append(fn.attr)
                fn = fn.value
            if isinstance(fn, ast.Name) and fn.id in names:
                target = ".".join([names[fn.id], *reversed(attrs)])
                if target.startswith("team."):
                    yield owner, target[5:]
        for child in ast.iter_child_nodes(node):
            yield from visit(child, owner)

    yield from visit(tree, None)


def cross_module_calls(data):
    locations = defaultdict(dict)
    for key, (path, start, _) in data["symbols"].items():
        locations[path][start] = key
    for path, refs in locations.items():
        tree = ast.parse(data["files"][path], filename=path)
        names = aliases(path, tree)
        if not names:
            continue
        for line, target in imported_calls(tree, names):
            if line in refs and target in data["symbols"]:
                calls = data["calls"].setdefault(refs[line], [])
                if target not in calls:
                    calls.append(target)


def area(key, features):
    for patterns, feature, label, anchor in AREAS:
        if feature in features and any(key == p or key.startswith(p + ".") for p in patterns.split()):
            return feature, label, anchor
    return None


def edge(feature, key, calls, anchor=None):
    # Prefer evidence at the intended step if both sides of a protocol use it.
    nodes = sorted(enumerate(feature["nodes"]), key=lambda pair: pair[1][1] != anchor)
    for index, node in nodes:
        if key in calls.get(node[1], ()):
            return index, "직접 호출"
    for index, node in nodes:
        if node[1] in calls.get(key, ()):
            return index, "호출자"
    return None


def attach(feature, key, parent, relation, label):
    feature["linked"][key] = label
    feature["nodes"].append([parent, key, label, "", relation + " · " + label])


def connect(data, entries, reports):
    cross_module_calls(data)
    features = {f["id"]: f for f in data["features"]}
    for f in features.values():
        f["linked"] = {}
    mapped = {n[1] for f in features.values() for n in f["nodes"]}
    remaining = {key: entries[key] for key in sorted(entries.keys() - mapped)}
    for key in list(remaining):
        match = area(key, features)
        if match:
            owner, label, anchor = match
            f = features[owner]
            fallback = next((i for i, n in enumerate(f["nodes"]) if n[1] == anchor), -1)
            parent, relation = edge(f, key, data["calls"], anchor) or (fallback, "업무 연관")
            attach(f, key, parent, relation, label)
            del remaining[key]

    # Grow outward from actual flow nodes. A cycle with no known neighbour
    # cannot claim a business feature solely on the basis of a filename.
    while remaining:
        links = {}
        for key in remaining:
            for f in features.values():
                match = edge(f, key, data["calls"])
                if match:
                    links[key] = (f, *match)
                    if match[1] == "직접 호출":
                        break
        if not links:
            break
        for key, (f, parent, relation) in links.items():
            label = f["nodes"][parent][2]
            attach(f, key, parent, relation, label)
            del remaining[key]
    return remaining


def connections(flow):
    return [dict(symbol=n[1], parent=flow["nodes"][n[0]][1] if n[0] >= 0 else None, relation=n[4])
            for n in flow["nodes"] if n[1] in flow["linked"]]
