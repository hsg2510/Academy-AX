"""Describe saved Python definitions without importing the application."""

import ast
import re
from pathlib import Path

FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
SCOPE = FUNCTION + (ast.ClassDef, ast.Lambda)
WRITE = re.compile(r"^(UPDATE|INSERT(?: OR \w+)? INTO|DELETE FROM|REPLACE INTO)\s+(\w+)", re.I)
MUTATE = {"write_text", "write_bytes", "unlink", "commit", "rollback", "append", "update", "add", "remove"}


def body_nodes(node):
    for child in ast.iter_child_nodes(node):
        if not isinstance(child, SCOPE):
            yield child
            yield from body_nodes(child)


def compact(text, size=85):
    value = " ".join(text.split())
    return value if len(value) <= size else value[:size-1] + "…"


def unique(items, limit):
    return ", ".join(list(dict.fromkeys(items))[:limit])


def statement(node, code):
    if isinstance(node, ast.Return):
        return "반환값은 " + code(node.value) + "입니다."
    if isinstance(node, ast.Raise):
        return (code(node.exc) + " 예외를 발생시킵니다.") if node.exc else "예외를 다시 전달합니다."
    if isinstance(node, (ast.Assign, ast.AnnAssign, ast.AugAssign)):
        return code(node) + " 구문으로 값을 설정합니다."
    if isinstance(node, ast.Expr) and isinstance(node.value, ast.Call):
        return code(node.value) + " 호출을 수행합니다."
    if isinstance(node, ast.Break):
        return "반복을 끝냅니다."
    if isinstance(node, ast.Continue):
        return "다음 반복으로 넘어갑니다."
    return ""


def effect(call, code):
    if not isinstance(call.func, ast.Attribute):
        return ""
    if call.func.attr in MUTATE:
        return code(call)
    if call.func.attr in ("execute", "executemany") and call.args:
        arg = call.args[0]
        if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and WRITE.match(arg.value.strip()):
            query = compact(arg.value, 240)
            operation, table = WRITE.match(query).groups()
            if operation.upper() == "UPDATE":
                transition = re.search(r"SET state='(\w+)'.*WHERE .*state='(\w+)'", query, re.I)
                if transition:
                    return f"{table} 테이블에서 {transition[2]} 상태를 {transition[1]} 상태로 바꿉니다."
            if operation.upper().startswith("INSERT"):
                return table + " 테이블에 행을 기록합니다."
            return compact(query)
    return ""


def outcome(node, code):
    if isinstance(node, ast.If):
        first = node.body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Call):
            write = effect(first.value, code)
            if write.endswith("."):
                return write
        return statement(first, code)
    return ""


def operation(call, code):
    name = code(call.func)
    if name == "threading.Thread":
        target = next((code(arg.value) for arg in call.keywords if arg.arg == "target"), None)
        if target:
            return target + " 실행을 담당할 스레드를 만듭니다."
    if name == "subprocess.Popen" and call.args:
        return code(call.args[0]) + " 명령을 자식 프로세스로 실행합니다."
    if name == "socket.socketpair":
        return "양방향 통신에 쓸 소켓 한 쌍을 만듭니다."
    if name == "fcntl.flock" and len(call.args) > 1 and "LOCK_EX" in code(call.args[1]):
        return code(call.args[0]) + " 파일의 배타 잠금을 요청합니다."
    if name.endswith(".write_text") and call.args:
        return code(call.args[0]) + " 값을 " + code(call.func.value) + " 경로에 씁니다."
    return ""


def behavior(code, constants, nodes, statements):
    calls, changes, errors, branches, returns, settings, calculations = [], [], [], [], [], [], []
    actions = []
    returned = {n.value.id for n in nodes if isinstance(n, ast.Return) and isinstance(n.value, ast.Name)}
    for n in nodes:
        if isinstance(n, ast.If):
            action = outcome(n, code)
            if action:
                condition = code(n.test)
                if isinstance(n.test, ast.Attribute) and n.test.attr == "rowcount" and isinstance(n.test.value, ast.Call):
                    write = effect(n.test.value, code)
                    if write.endswith("."):
                        branches.append(write + " 변경된 행이 있으면 " + action)
                        continue
                branches.append(condition + " 분기에서 " + action)
        elif isinstance(n, ast.Expr) and isinstance(n.value, ast.Call) and n in statements:
            if not effect(n.value, code) and not operation(n.value, code):
                actions.append(statement(n, code))
        elif isinstance(n, ast.Call):
            if isinstance(n.func, ast.Name) or isinstance(n.func, ast.Attribute):
                action = operation(n, code)
                if action:
                    actions.append(action)
                calls.append(code(n.func))
            mutation = effect(n, code)
            if mutation:
                changes.append(mutation)
        elif isinstance(n, ast.Return):
            returns.append(code(n.value))
        elif isinstance(n, ast.Raise):
            errors.append(statement(n, code))
        elif isinstance(n, ast.ExceptHandler):
            action = statement(n.body[0], code)
            errors.append((code(n.type) if n.type else "모든") + " 예외를 잡습니다. " + action)
        elif isinstance(n, (ast.Assign, ast.AnnAssign, ast.AugAssign)):
            targets = n.targets if isinstance(n, ast.Assign) else [n.target]
            if any(isinstance(t, (ast.Attribute, ast.Subscript)) for t in targets):
                changes.append(code(n))
            elif any(isinstance(t, ast.Name) and t.id in returned for t in targets):
                calculations.append(code(n))
        elif isinstance(n, ast.Name) and n.id in constants:
            settings.append(n.id + "=" + constants[n.id])
    text = []
    if calculations:
        text.append("반환값을 정하는 구문은 " + unique(calculations, 3) + "입니다.")
    if settings:
        text.append("참조하는 설정값은 " + unique(settings, 3) + "입니다.")
    text.extend(branches)
    text.extend(dict.fromkeys(actions))
    for change in dict.fromkeys(changes):
        if change.endswith(".") and not any(change in line for line in branches):
            text.append(change)
    if returns and not (len(returns)==1 and any("반환값은 " + returns[0] + "입니다." in b for b in branches)):
        text.append("반환식은 " + unique(returns, 5) + "입니다.")
    if changes and not all(change.endswith(".") for change in changes):
        text.append("상태 변경 구문은 " + unique(changes, 2) + "입니다.")
    if errors and not any(errors[0] in line for line in text):
        text.append(errors[0])
    if calls:
        text.append("본문에서 " + unique(calls, 6) + " 등을 호출합니다.")
    return text, changes, errors


def describe(fn, code, constants):
    if isinstance(fn, ast.ClassDef):
        methods = unique((n.name for n in fn.body if isinstance(n, FUNCTION)), 6)
        caption = "정의된 메서드는 " + methods + "입니다." if methods else "클래스 정의입니다."
        return caption, [], [], caption
    args = fn.args
    params = [a.arg for a in args.posonlyargs + args.args + args.kwonlyargs if a.arg not in ("self", "cls")]
    params += [a.arg for a in (args.vararg, args.kwarg) if a]
    text = [fn.name + ("의 입력은 " + unique(params, 6) + "입니다." if params else " 호출에는 별도 인자가 없습니다.")]
    nodes = [n for stmt in fn.body if not isinstance(stmt, SCOPE) for n in (stmt, *body_nodes(stmt))]
    behavior_text, changes, errors = behavior(code, constants, nodes, fn.body)
    text.extend(behavior_text)
    return " ".join(text), changes, errors, " ".join(behavior_text or text)


def public(path, node):
    p = Path(path)
    if {"tests", "testing", "fixtures"}.intersection(p.parts) or p.stem.startswith("test_"):
        return False
    if p.stem in ("test", "tests", "smoke", "conftest") or p.stem.endswith(("_test", "_smoke")):
        return False
    return isinstance(node, FUNCTION) and not node.name.startswith(("_", "test_"))


def analyze(path, source, tree, prefix, reports, entries):
    lines = source.encode().split(b"\n")

    def code(node):
        if node is None:
            return "None"
        chunk = lines[node.lineno-1:node.end_lineno]
        chunk[-1] = chunk[-1][:node.end_col_offset]
        chunk[0] = chunk[0][node.col_offset:]
        return compact(b" ".join(chunk).decode())

    constants = {n.targets[0].id: code(n.value) for n in tree.body if isinstance(n, ast.Assign)
                 and isinstance(n.targets[0], ast.Name) and n.targets[0].id.isupper()
                 and isinstance(n.value, ast.Constant) and type(n.value.value) in (int, float, bool)}
    def scan(body, parent, exported):
        for node in body:
            if isinstance(node, FUNCTION + (ast.ClassDef,)):
                key = parent + "." + node.name
                reports[key] = describe(node, code, constants)
                if exported and public(path, node):
                    entries[key] = prefix
                scan(node.body, key, exported and isinstance(node, ast.ClassDef)
                     and not node.name.startswith(("_", "Test")))
            elif isinstance(node, ast.stmt):
                scan(ast.iter_child_nodes(node), parent, False)
    scan(tree.body, prefix, True)


def discovered(key, group, calls, reports):
    nodes, seen = [], set()
    def visit(ref, parent):
        if ref in seen or ref not in reports:
            return
        seen.add(ref)
        index = len(nodes)
        nodes.append([parent, ref, ref.split(".")[-1], ""])
        for target in calls.get(ref, []):
            visit(target, index)
    visit(key, -1)
    return dict(id="auto-" + key, auto=True, group=group, title=key, tests=[], nodes=nodes, spec="")


def enrich(data, reports, entries):
    features = data["features"]
    mapped = {n[1] for f in features for n in f["nodes"]}
    # Start independent workflows at their outermost public caller. A cycle
    # without an entry point gets a single deterministic root on the second pass.
    called = {target for key in entries for target in data["calls"].get(key, [])}
    for key in sorted(entries, key=lambda k: (k in called, k)):
        if key in mapped:
            continue
        feature = discovered(key, entries[key], data["calls"], reports)
        features.append(feature)
        mapped.update(n[1] for n in feature["nodes"])
    for f in features:
        if not f.get("auto"):
            f["design"] = [f.get("designSummary", f["summary"]), f["state"], f["failure"]]
            f["notes"] = [n[3] for n in f["nodes"]]
        states, errors, steps = [], [], []
        for node in f["nodes"]:
            ref = node[1]
            text, changes, failures, highlight = reports[ref]
            steps.append(node[2] + " · " + highlight)
            node[3] = text
            if changes:
                states.append(ref + " · " + unique(changes, 3))
            if failures:
                errors.append(ref + " · " + " ".join(dict.fromkeys(failures[:3])))
        f["summary"] = "\n".join(steps)
        if not f.get("auto"):
            labels = [n[2] for n in f["nodes"]]
            intro = f'{labels[0]} 단계는 {f["nodes"][0][1]}에서 시작합니다.'
            if f.get("missing"):
                intro = "현재 확인되는 첫 단계는 " + labels[0] + "입니다."
            if len(labels) > 1:
                intro += " 이 흐름에는 " + unique(labels[1:], 4) + " 단계가 포함됩니다."
            highlights = [change for n in f["nodes"] for change in reports[n[1]][1]
                          if "테이블에서" in change]
            first, sep, _ = reports[f["nodes"][0][1]][3].partition("다. ")
            f["overview"] = intro + " " + compact(highlights[0] if highlights else first + sep, 145)
        f["state"] = "\n".join(states) or "직접 대입이나 저장 호출을 식별하지 못했습니다."
        f["failure"] = "\n".join(errors) or "직접 예외를 발생시키거나 잡는 구문이 보이지 않습니다."
