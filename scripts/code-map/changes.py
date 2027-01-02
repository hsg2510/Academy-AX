"""Compare implementation snapshots. Only structural facts leave the local index."""
import ast
import collections
import functools
import json
import re
import subprocess
from pathlib import Path

import explain
import flows


def git(root, *args, stdin=None):
    return subprocess.run(["/usr/bin/git", "-C", str(root), *args], input=stdin,
                          capture_output=True, check=True, timeout=8,
                          env={"PATH": "/usr/bin:/bin", "GIT_NO_LAZY_FETCH": "1"}).stdout


def head(root):
    if not (root / ".git").exists():
        return ""
    try:
        return git(root, "rev-parse", "--verify", "HEAD").decode().strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def tracked(root, commit):
    blobs = {}
    for row in git(root, "ls-tree", "-rz", commit, "--", "team").split(b"\0"):
        if not row.startswith(b"100"):
            continue
        metadata, name = row.split(b"\t", 1)
        path = name.decode()
        if path.endswith(".py") or path.startswith("team/roles/") or path == "team/skills/ax-work/SKILL.md":
            blobs[path] = metadata.split()[-1]
    raw = git(root, "cat-file", "--batch", stdin=b"".join(h + b"\n" for h in blobs.values()))
    source, start = {}, 0
    for name in blobs:
        end = raw.index(b"\n", start)
        length = int(raw[start:end].split()[-1])
        source[name] = raw[end+1:end+1+length].decode()
        start = end + length + 2
    return source


DEFS = (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)


def canonical(node):
    if isinstance(node, ast.AST):
        return [type(node).__name__, [(key, canonical(value)) for key, value in ast.iter_fields(node)
                                      if value is not None and value != []]]
    if isinstance(node, list):
        return [canonical(v) for v in node]
    return repr(node)


OPS = {ast.Eq:"==", ast.NotEq:"!=", ast.Gt:">", ast.GtE:">=", ast.Lt:"<", ast.LtE:"<=",
       ast.In:"in", ast.NotIn:"not in", ast.Is:"is", ast.IsNot:"is not", ast.Add:"+",
       ast.Sub:"-", ast.Mult:"*", ast.Div:"/", ast.Mod:"%", ast.And:"and", ast.Or:"or"}


def expr(n):
    if isinstance(n, ast.Constant):
        if type(n.value) in (int, float) and abs(n.value) < 100000:
            return str(n.value)
        if isinstance(n.value, (str, bytes)):
            return ("문자열 " if isinstance(n.value, str) else "바이트 ") + str(len(n.value)) + "자"
        return str(n.value) if n.value is None or isinstance(n.value, bool) else "리터럴"
    if isinstance(n, ast.Name):
        return n.id
    if isinstance(n, ast.Subscript):
        return expr(n.value) + "[" + expr(n.slice) + "]"
    if isinstance(n, ast.Attribute):
        return expr(n.value) + "." + n.attr
    if isinstance(n, ast.Call):
        return expr(n.func) + "(" + ", ".join(expr(a) for a in n.args[:3]) + ")"
    if isinstance(n, ast.Compare):
        return expr(n.left) + " " + OPS.get(type(n.ops[0]), "비교") + " " + expr(n.comparators[0])
    if isinstance(n, ast.BinOp):
        return expr(n.left) + " " + OPS.get(type(n.op), "연산") + " " + expr(n.right)
    if isinstance(n, ast.UnaryOp) and isinstance(n.op, ast.Not):
        return "not " + expr(n.operand)
    if isinstance(n, ast.BoolOp):
        return (" " + OPS[type(n.op)] + " ").join(map(expr, n.values))
    return type(n).__name__


def evidence(nodes):
    result = []
    for node in nodes:
        for n in ast.walk(node):
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
                result.append("입력 " + ", ".join(a.arg for a in n.args.posonlyargs+n.args.args+n.args.kwonlyargs))
            elif isinstance(n, (ast.If, ast.While, ast.IfExp)):
                result.append("조건 " + expr(n.test))
            elif isinstance(n, ast.Return):
                result.append("반환 " + expr(n.value))
            elif isinstance(n, ast.Raise):
                result.append("예외 " + expr(n.exc))
            elif isinstance(n, ast.Call):
                result.append("호출 " + expr(n))
                if isinstance(n.func, ast.Attribute) and n.func.attr == "execute" and n.args:
                    stmt = n.args[0]
                    if isinstance(stmt, ast.Constant) and isinstance(stmt.value, str):
                        action = re.match(r"\s*(CREATE TABLE|UPDATE|DELETE|SELECT|INSERT|REPLACE)\b", stmt.value, re.I)
                        if action:
                            result.append("DB 작업 " + action[1].upper())
            elif isinstance(n, (ast.Import, ast.ImportFrom)):
                for alias in n.names:
                    result.append("의존 " + (getattr(n, "module", None) or "") + "." + alias.name)
            elif isinstance(n, ast.Assign):
                result.append("대입 " + expr(n.targets[0]) + " = " + expr(n.value))
            elif isinstance(n, ast.ExceptHandler):
                result.append("예외 처리 " + expr(n.type))
    return [text[:130] for text in result]


def frame(data, revision):
    records, owners, locations = {}, {}, collections.defaultdict(dict)
    constants, readers = {}, {}
    for key, (path, line, _) in data["symbols"].items():
        locations[path][line] = key
    for path, text in data["files"].items():
        if not path.endswith(".py"):
            records[path] = [explain.digest(text), ["설정 또는 지침 문서"]]
            continue
        stem = Path(path).stem
        if stem.startswith("test_") or stem.endswith(("_smoke", "_test")) or stem in ("smoke", "conftest"):
            continue
        tree = ast.parse(text)
        top = [n for n in tree.body if not isinstance(n, DEFS + (ast.Expr,))]
        constants[path] = {target.id:explain.digest(canonical(stmt)) for stmt in top
                           if isinstance(stmt, (ast.Assign, ast.AnnAssign))
                           for target in (stmt.targets if isinstance(stmt, ast.Assign) else [stmt.target])
                           if isinstance(target, ast.Name) and target.id.isupper()}
        if top:
            records[path] = [explain.digest(canonical(top)), evidence(top)]
        for n in ast.walk(tree):
            if not isinstance(n, DEFS) or n.lineno not in locations[path] or n.name.startswith("test_"):
                continue
            key = locations[path][n.lineno]
            if isinstance(n, ast.ClassDef):
                n.body = [s for s in n.body if not isinstance(s, DEFS)]
            records[key] = [explain.digest(canonical(n)), evidence([n])]
            refs = {v.id for v in ast.walk(n) if isinstance(v, ast.Name) and isinstance(v.ctx, ast.Load)}
            used = sorted(refs.intersection(constants[path]))
            if used:
                readers[key] = [path,used]
    for f in data.get("features", []):
        for key in [n[1] for n in f["nodes"]] + f.get("resources", []):
            owners.setdefault(key, []).append(f["id"])
    calls = {k:v for k,v in data["calls"].items() if k in records and v}
    return dict(revision=revision, records=records, owners=owners, calls=calls, constants=constants, readers=readers)


@functools.lru_cache(maxsize=2)
def committed(root, commit, index):
    source = tracked(root, commit)
    data = index(source, True)
    flows.cross_module_calls(data)
    return frame(data, explain.digest(source))


def summarize(record, other):
    if not record:
        return "없음"
    lines = record[1]
    counts = collections.Counter(other[1] if other else [])
    novel = []
    for line in lines:
        if counts[line]:
            counts[line] -= 1
        elif line not in novel:
            novel.append(line)
    if not novel and other:
        return "이쪽에만 있는 구문 단서 없음"
    return " · ".join(novel[:5]) or "정의됨"


def paths_to_changes(state, other, items):
    reverse = collections.defaultdict(set)
    for caller, targets in state["calls"].items():
        for target in targets:
            reverse[target].add(caller)
    for caller, (path, names) in state.get("readers", {}).items():
        before = other.get("constants", {}).get(path, {})
        if path in items and any(state["constants"][path][name] != before.get(name) for name in names):
            reverse[path].add(caller)
    paths = {key:[key] for key in items if key in state["records"]}
    queue = collections.deque(paths)
    while queue:
        child = queue.popleft()
        for caller in sorted(reverse[child]):
            if caller not in paths:
                paths[caller] = [caller] + paths[child]
                queue.append(caller)
    return paths


def compare(old, new, title, features):
    items, affected = {}, {}
    for key in sorted(old["records"].keys() | new["records"].keys()):
        a, b = old["records"].get(key), new["records"].get(key)
        if a and b and a[0] == b[0]:
            continue
        kind = "removed" if not b else "added" if not a else "modified"
        owners = set(old["owners"].get(key, [])) | set(new["owners"].get(key, []))
        items[key] = dict(kind=kind, proof=explain.digest([a and a[0],b and b[0]]), before=summarize(a,b), after=summarize(b,a),
                          features=sorted(owners.intersection(features)))
    paths = paths_to_changes(new, old, items)
    past = paths_to_changes(old, new, items)
    previous_only = past.keys() - paths.keys()
    paths.update({key:past[key] for key in previous_only})
    consumers = collections.defaultdict(set)
    for fid, f in features.items():
        direct = [k for k, item in items.items() if fid in item["features"]]
        impact = {n[1]:paths[n[1]] for n in f["nodes"] if n[1] in paths and n[1] not in items}
        if direct or impact:
            affected[fid] = dict(direct=direct, impact=impact, former=sorted(previous_only.intersection(impact)))
            for k in direct + [p[-1] for p in impact.values()]:
                consumers[k].add(fid)
    for fid, f in affected.items():
        keys = f["direct"] + [path[-1] for path in f["impact"].values()]
        f["others"] = sorted(set().union(*(consumers[k] for k in keys)) - {fid})
    return dict(base=old["revision"][:8], title=title, items=items, features=affected)


def history_file(root):
    return root / ".ade/code-map-history.json"


def previous(root, current):
    file = history_file(root)
    if file.resolve() != file or not file.is_file():
        return None
    try:
        history = json.loads(file.read_text())
        latest = history["current"]
        if ({k: v[0] for k,v in latest["records"].items()} ==
                {k: v[0] for k,v in current["records"].items()}):
            return history["previous"]
        return latest
    except (OSError, ValueError, KeyError, TypeError):
        return None


def prepare(root, data, index, history):
    current = frame(data, data["revision"])
    prior = previous(root, current)
    if history is not None:
        history.update(current=current, previous=prior)
    features = {f["id"]:f for f in data["features"]}
    diffs = [compare(prior, current, "직전 생성", features)] if prior else []
    commit = head(root)
    if commit:
        try:
            diffs.append(compare(committed(root, commit, index), current, "Git HEAD", features))
        except (OSError, ValueError, SyntaxError, subprocess.SubprocessError):
            data["unresolved"].append(dict(title="Git 기준 비교 불가", missing=[commit[:8]]))
    data["diffs"] = diffs
    return jobs(diffs, features, explain.read(explain.location(root)))


def jobs(diffs, features, saved):
    work = {}
    for diff in diffs:
        for fid, group in diff["features"].items():
            paths = list(group["impact"].values())
            keys = list(dict.fromkeys(group["direct"] + [p[-1] for p in paths]))
            changes = [[k, diff["items"][k]["before"], diff["items"][k]["after"]] for k in keys]
            info = dict(delta=features[fid]["title"], changes=changes[:12], callers=paths[:5],
                        related=[features[other]["title"] for other in group["others"]])
            info["former"] = group["former"]
            fingerprint = explain.digest([explain.DIFF_PROMPT, info, changes,
                                          [diff["items"][k]["proof"] for k in keys]])
            if fingerprint in saved:
                group["ai"] = saved[fingerprint]
            else:
                work[fingerprint] = info
    return list(work.items())
