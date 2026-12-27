"""Generate an offline map. Read the local source tree, never import team code."""

import argparse
import ast
import hashlib
import json
import re
import os
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
# Isolated launchd process imports only the companion installed beside this file.
sys.path.insert(0, str(HERE))
import narrative
import explain
import flows
import changes

ROOT = HERE.parents[1]
TARGET = ROOT / "docs/code-map.html"


def sandbox_snapshot(folder, revision):
    manifest = HERE / "sandbox.json"
    path = folder / (revision + ".json")
    for item in (manifest, path):
        if item.resolve() != item or not item.is_file() or item.stat().st_nlink != 1:
            raise ValueError("missing or linked code map input")
    expected = json.loads(manifest.read_text())
    data = path.read_bytes()
    if expected != {"revision": revision, "sha256": hashlib.sha256(data).hexdigest()}:
        raise ValueError("code map revision or source mismatch")
    return json.loads(data)


def version(source):
    raw = json.dumps(source, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def inputs():
    paths = list((ROOT / "team").rglob("*.py"))
    roles = ["secretary", "product", "ux", "engineering", "research", "policy"]
    paths += [ROOT / "team/roles" / (role + ".md") for role in roles]
    paths += [ROOT / "team/roles/config.yaml", ROOT / "team/skills/ax-work/SKILL.md"]
    paths += list((ROOT / "docs/specs").glob("*.md"))
    for path in sorted(paths):
        name = path.relative_to(ROOT).as_posix()
        if any(part.startswith(".") or part in ("__pycache__", "node_modules") for part in path.relative_to(ROOT).parts):
            continue
        yield path


def local_source():
    source = {}
    for path in inputs():
        name = path.relative_to(ROOT).as_posix()
        if path.resolve() != path or not path.is_file() or path.stat().st_nlink != 1:
            raise ValueError("missing or linked map source: " + name)
        text = path.read_text(encoding="utf-8")
        if name.startswith("docs/specs/"):
            text = "\n".join(line for line in text.splitlines() if line.startswith("### "))
        source[name] = text
    return dict(sorted(source.items()))


def snapshot(revision):
    if ROOT == Path("/work/repo"):
        if not re.fullmatch("[a-f0-9]{64}", revision):
            raise ValueError("invalid map version")
        return sandbox_snapshot(ROOT / ".ade/code-map", revision)
    return local_source()


def module(path):
    return path[5:-3].replace("/", ".").removesuffix(".__init__")


def definitions(nodes, prefix, path, symbols):
    for node in nodes:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            key = prefix + "." + node.name
            if key in symbols:
                raise ValueError("Duplicate symbol " + key)
            symbols[key] = [path, node.lineno, node.end_lineno]
            definitions(node.body, key, path, symbols)
        elif isinstance(node, ast.stmt):
            # Tool callbacks are declared inside the registration loop.
            definitions(ast.iter_child_nodes(node), prefix, path, symbols)


def dependencies(tree, path, modules):
    package = ["team", *path.split("/")[1:-1]]
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            found.update(n.name[5:] for n in node.names if n.name.startswith("team."))
        if not isinstance(node, ast.ImportFrom):
            continue
        base = package[:len(package) - node.level + 1] if node.level else []
        name = ".".join(base + ([node.module] if node.module else []))
        if name != "team" and not name.startswith("team."):
            continue
        for alias in node.names:
            child = (name + "." + alias.name)[5:]
            found.add(child if child in modules else name[5:])
    return sorted(modules[key] for key in found if key in modules and modules[key] != path)


class DirectCalls(ast.NodeVisitor):
    """Conservative local name matching. Never execute project code."""

    def __init__(self, path, calls):
        self.owner = self.module = module(path)
        self.calls = calls
        self.classes = []

    def visit_ClassDef(self, node):
        parent = self.owner
        self.owner += "." + node.name
        self.classes.append(self.owner)
        self.generic_visit(node)
        self.classes.pop()
        self.owner = parent

    def visit_FunctionDef(self, node):
        parent = self.owner
        self.owner += "." + node.name
        for statement in node.body:
            self.visit(statement)
        self.owner = parent

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_Call(self, node):
        fn = node.func
        if isinstance(fn, ast.Name):
            self.calls.setdefault(self.owner, set()).add(self.module + "." + fn.id)
        elif (self.classes and isinstance(fn, ast.Attribute)
              and isinstance(fn.value, ast.Name) and fn.value.id in ("self", "cls")):
            self.calls.setdefault(self.owner, set()).add(self.classes[-1] + "." + fn.attr)
        self.generic_visit(node)


def index(snapshot, live=False, reports=None, entries=None):
    calls = {}
    files = {k: v for k, v in snapshot.items() if k.endswith(".py")}
    modules = {module(path): path for path in files}
    symbols, imports = {}, {}
    for path, text in files.items():
        tree = ast.parse(text, filename=path)
        definitions(tree.body, module(path), path, symbols)
        imports[path] = dependencies(tree, path, modules)
        if live:
            DirectCalls(path, calls).visit(tree)
            if reports is not None:
                narrative.analyze(path, text, tree, module(path), reports, entries)
    materials = {k: v for k, v in snapshot.items() if k.startswith("team/") and k not in files}
    files.update(materials)
    imports.update({k: [] for k in materials})
    headings = {k: v for k, v in snapshot.items() if k.startswith("docs/specs/")}
    data = dict(files=files, symbols=symbols, imports=imports, headings=headings)
    if live:
        data["calls"] = {
            caller: sorted(targets.intersection(symbols))
            for caller, targets in calls.items() if caller in symbols
        }
    return data


def features(symbols, snapshot, unresolved):
    specs = {
        key: [path, title]
        for path, text in snapshot.items() if path.startswith("docs/specs/")
        for key, title in re.findall(r"^### (\S+) (.+)$", text, re.M)
    }
    seen = set()
    for group, title in (("core", "요청과 실행"), ("knowledge", "팀 지식"), ("special", "조사와 디자인")):
        for item in json.loads((HERE / (group + ".json")).read_text()):
            for field in ("id", "title", "summary", "spec", "state", "failure"):
                if not isinstance(item[field], str) or not item[field].strip():
                    raise ValueError("invalid feature " + field)
            for parent, *labels in item["nodes"]:
                if type(parent) is not int or not all(isinstance(v, str) and v for v in labels):
                    raise ValueError("invalid feature node")
            key = item["id"]
            if key in seen or not key.isalpha() or not item["nodes"] or not item["tests"]:
                raise ValueError(key)
            seen.add(key)
            if len({n[1] for n in item["nodes"]}) != len(item["nodes"]):
                raise ValueError("duplicate node: " + key)
            refs = [node[1] for node in item["nodes"]] + item["tests"]
            missing = [ref for ref in refs if ref not in symbols]
            if item["spec"] not in specs:
                missing.append(item["spec"])
            if missing:
                unresolved.append(dict(title=item["title"], missing=missing))
                continue
            for resource in item.get("resources", []):
                if resource not in snapshot or not resource.startswith("team/"):
                    raise ValueError(resource)
            for i, (parent, ref, *rest) in enumerate(item["nodes"]):
                if ref not in symbols or not (-int(i == 0) <= parent < i) or len(rest) not in (2, 3):
                    raise ValueError((key, i, parent, ref))
            for test in item["tests"]:
                if test not in symbols or not test.split(".")[-1].startswith("test_"):
                    raise ValueError(test)
                path, line, _ = symbols[test]
                if not snapshot[path].splitlines()[line-1].lstrip().startswith(("def ", "async def ")):
                    raise ValueError(test)
            yield dict(item, group=title, specInfo=specs[item["spec"]])


def build(strict=True, requests=None, history=None):
    revision = (HERE / "revision").read_text().strip()
    source = snapshot(revision)
    template = (HERE / "template.html").read_text()
    live = "AX_LIVE_ID" in template
    reports, entries = {}, {}
    data = index(source, live, reports, entries)
    data["revision"] = version(source)
    unresolved = []
    data["features"] = list(features(data["symbols"], source, unresolved))
    if live:
        remaining = flows.connect(data, entries, reports)
        narrative.enrich(data, reports, remaining)
        data["unresolved"] = unresolved
        work = changes.prepare(ROOT, data, index, history)
        work.extend(explain.prepare(data, explain.location(ROOT)))
        if requests is not None:
            requests.extend(work)
    if not data["features"] or (unresolved and strict):
        raise ValueError("check map references: " + str(unresolved))
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    if template.count("AX_DATA") != 1:
        raise ValueError("missing data slot")
    digest = hashlib.sha256((template + payload).encode()).hexdigest()
    return template.replace("AX_LIVE_ID", digest[:32]).replace("AX_DATA", payload)


def write_changed(path, text):
    if path.parent.resolve() != path.parent or path.is_symlink():
        raise ValueError("unsafe output path")
    data = text.encode()
    if path.exists() and path.read_bytes() == data:
        return False
    fd, name = tempfile.mkstemp(prefix=".map-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as out:
            out.write(data)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)
    return True


def signal(value):
    write_changed(TARGET.with_suffix(".live.css"), ":root {\n    --ax-map: " + value + ";\n}\n")


def publish(html, history=None):
    marker = re.search(r'content="ax-([a-f0-9]{32})"', html)
    if not marker:
        raise ValueError("missing live version marker")
    changed = write_changed(TARGET, html)
    if history:
        file = changes.history_file(ROOT)
        file.parent.mkdir(exist_ok=True)
        write_changed(file, json.dumps(history, ensure_ascii=False, separators=(",", ":")))
    signal("v" + marker[1])
    return changed


def signature():
    paths = list(inputs())
    paths.extend(HERE / name for name in ("template.html", "core.json", "special.json", "knowledge.json"))
    result = []
    for path in paths:
        info = path.lstat()
        result.append((str(path), info.st_mtime_ns, info.st_ctime_ns, info.st_size, info.st_ino))
    return result


def outputs():
    result = []
    for path in (TARGET, TARGET.with_suffix(".live.css")):
        try:
            st = path.lstat()
            result.append((st.st_ino, st.st_size, st.st_ctime_ns))
        except FileNotFoundError:
            result.append(None)
    return result


def observed(worker):
    paths = signature()
    paths.append(changes.head(ROOT))
    if worker and worker.cache.is_file():
        paths.append(worker.cache.stat().st_mtime_ns)
    return paths


def watch(interval, worker=None):
    previous = pending = error = written = None
    while True:
        try:
            current = observed(worker)
            if current != pending:
                pending = current
            elif current != previous or error or outputs() != written:
                requests, history = [], {}
                html = build(strict=False, requests=requests, history=history)
                if current == observed(worker):
                    if publish(html, history) or error or previous is None:
                        print(time.ctime(), "updated", TARGET, flush=True)
                    previous, error, written = current, None, outputs()
                    if worker:
                        worker.submit(requests)
            if worker and current == previous and not error:
                worker.tick()
        except Exception as exc:
            message = f"{type(exc).__name__}: {exc}"
            if error != message:
                print(time.ctime(), message, file=sys.stderr, flush=True)
                error = message
                try:
                    signal("error")
                except (OSError, ValueError):
                    pass
            time.sleep(max(interval, 1))
        time.sleep(interval)


def check(html):
    if ROOT == Path("/work/repo"):
        revision = (HERE / "revision").read_text().strip()
        pins = json.loads((ROOT / "team/sandbox/map-pins.json").read_text())
        if pins["revision"] != revision or pins["html"] != hashlib.sha256(html.encode()).hexdigest():
            raise SystemExit("Code map does not match the reviewed snapshot")
        if version(snapshot(revision)) != revision:
            raise SystemExit("Code map inputs changed")
    if TARGET.read_bytes() != html.encode():
        raise SystemExit("Run python3 scripts/code-map/build.py to refresh docs/code-map.html")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--watch", type=Path)
    parser.add_argument("--interval", type=float, default=1)
    parser.add_argument("--ai", action="store_true")
    args = parser.parse_args()
    if args.watch:
        ROOT = args.watch.resolve()
        HERE = ROOT / "scripts/code-map"
        TARGET = ROOT / "docs/code-map.html"
        worker = explain.Worker(explain.location(ROOT)) if args.ai else None
        watch(max(0.1, args.interval), worker)
    elif args.check:
        check(build())
    else:
        history = {}
        publish(build(history=history), history)
