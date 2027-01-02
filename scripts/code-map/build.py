"""Generate an offline map. Read the local source tree, never import team code."""

import argparse
import ast
import hashlib
import json
import re
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import narrative
import explain
import flows
import changes

ROOT = HERE.parents[1]
TARGET = ROOT / "docs/code-map.html"


def sandbox_snapshot(path, revision, pins):
    manifest = HERE / "sandbox.json"
    for item in (manifest, path):
        if item.resolve() != item or not item.is_file() or item.stat().st_nlink != 1:
            raise ValueError("missing or linked code map input")
    expected = json.loads(manifest.read_text())
    data = path.read_bytes()
    if pins["revision"] != revision or hashlib.sha256(data).hexdigest() != pins["html"]:
        raise ValueError("unapproved code map HTML")
    payload = data.decode().split('<script type="application/x-map" id="data">', 1)[1]
    embedded = json.loads(payload.split("</script>", 1)[0])
    source = {**embedded["files"], **embedded["headings"]}
    if expected != {"revision": revision, "sha256": revision} or version(source) != revision:
        raise ValueError("code map revision or source mismatch")
    return source


def version(source):
    raw = json.dumps(source, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode()).hexdigest()


def inputs():
    paths = list((ROOT / "team").rglob("*.py"))
    roles = ["secretary", "product", "ux", "engineering", "research", "policy"]
    materials = [ROOT / "team/roles" / (role + ".md") for role in roles]
    materials += [ROOT / "team/roles/config.yaml", ROOT / "team/skills/ax-work/SKILL.md"]
    for path in materials:
        try:
            path.lstat()
        except FileNotFoundError:
            continue
        paths.append(path)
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
        pins = json.loads((ROOT / "team/sandbox/map-pins.json").read_text())
        return sandbox_snapshot(TARGET, revision, pins)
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


def index(snapshot, interactive=False, reports=None, entries=None):
    calls = {}
    files = {k: v for k, v in snapshot.items() if k.endswith(".py")}
    modules = {module(path): path for path in files}
    symbols, imports = {}, {}
    for path, text in files.items():
        tree = ast.parse(text, filename=path)
        definitions(tree.body, module(path), path, symbols)
        imports[path] = dependencies(tree, path, modules)
        if interactive:
            DirectCalls(path, calls).visit(tree)
            if reports is not None:
                narrative.analyze(path, text, tree, module(path), reports, entries)
    materials = {k: v for k, v in snapshot.items() if k.startswith("team/") and k not in files}
    files.update(materials)
    imports.update({k: [] for k in materials})
    headings = {k: v for k, v in snapshot.items() if k.startswith("docs/specs/")}
    data = dict(files=files, symbols=symbols, imports=imports, headings=headings)
    if interactive:
        data["calls"] = {
            caller: sorted(targets.intersection(symbols))
            for caller, targets in calls.items() if caller in symbols
        }
    return data


def features(symbols, snapshot, unresolved, catalog=None):
    specs = {
        key: [path, title]
        for path, text in snapshot.items() if path.startswith("docs/specs/")
        for key, title in re.findall(r"^### (\S+) (.+)$", text, re.M)
    }
    seen = set()
    for group, title in (("core", "요청과 실행"), ("knowledge", "팀 지식"), ("special", "조사와 디자인")):
        items = catalog[group] if catalog is not None else json.loads((HERE / (group + ".json")).read_text())
        for item in items:
            managed = item.get("managed") is True
            if managed and not isinstance(item["spec"],str):
                raise ValueError("invalid spec")
            for field in ("id", "title", "summary", "spec", "state", "failure"):
                if managed and field == "spec" and not item[field]:
                    continue
                if not isinstance(item[field], str) or not item[field].strip():
                    raise ValueError("invalid feature " + field)
            for parent, *labels in item["nodes"]:
                if type(parent) is not int or not all(isinstance(v, str) and v for v in labels):
                    raise ValueError("invalid feature node")
            key = item["id"]
            if key in seen or not key.isalpha() or not item["nodes"] or not isinstance(item["tests"], list) or (not managed and not item["tests"]):
                raise ValueError(key)
            seen.add(key)
            if len({n[1] for n in item["nodes"]}) != len(item["nodes"]):
                raise ValueError("duplicate node: " + key)
            for i, (parent, ref, *rest) in enumerate(item["nodes"]):
                if not (-int(i == 0 or managed) <= parent < i) or len(rest) not in (2, 3):
                    raise ValueError((key, i, parent, ref))
            for test in item["tests"]:
                if not isinstance(test, str) or not test.split(".")[-1].startswith("test_"):
                    raise ValueError(test)
                if test in symbols:
                    path, line, _ = symbols[test]
                    if not snapshot[path].splitlines()[line-1].lstrip().startswith(("def ", "async def ")):
                        raise ValueError(test)
            for resource in item.get("resources", []):
                if not isinstance(resource, str) or not resource.startswith("team/") or ".." in Path(resource).parts:
                    raise ValueError("invalid map resource")
            resolved = resolve(item, symbols, specs, snapshot, unresolved)
            if resolved:
                yield dict(resolved, group=title, specInfo=specs.get(item["spec"]))


def resolve(item, symbols, specs, source, unresolved):
    """Keep present nodes and only edges whose two original endpoints exist."""
    result = dict(item)
    nodes, positions, missing = [], {}, []
    for index, (parent, ref, *labels) in enumerate(item["nodes"]):
        if ref not in symbols:
            missing.append(ref)
            continue
        positions[index] = len(nodes)
        if parent != -1 and parent not in positions:
            labels = labels[:2] + ["상위 단계 미연결"]
        nodes.append([positions.get(parent, -1), ref, *labels])
    result["nodes"] = nodes
    for field, available in (("tests", symbols), ("resources", source)):
        if field in item:
            result[field] = [ref for ref in item[field] if ref in available]
            missing.extend(ref for ref in item[field] if ref not in available)
    if item["spec"] and item["spec"] not in specs:
        missing.append(item["spec"])
        result["spec"] = ""
    if missing:
        unresolved.append(dict(id=item["id"], title=item["title"], missing=missing))
        result["missing"] = missing
    return result if nodes else None


def build(strict=False, requests=None, history=None, catalog=None, result=None):
    isolated = ROOT == Path("/work/repo")
    source = snapshot((HERE / "revision").read_text().strip() if isolated else "")
    template = (HERE / "template.html").read_text()
    interactive = "AX_BUILD_ID" in template
    reports, entries = {}, {}
    data = index(source, interactive, reports, entries)
    data["revision"] = version(source)
    unresolved = []
    data["features"] = list(features(data["symbols"], source, unresolved, catalog))
    if unresolved and (strict or isolated or not interactive):
        raise ValueError("check map references: " + str(unresolved))
    if interactive:
        remaining = flows.connect(data, entries, reports)
        for flow in data["features"]:
            expected = flow.pop("connections", None)
            if strict and catalog is None and expected is not None and expected != flows.connections(flow):
                raise ValueError("stale flow connections: " + flow["id"])
        narrative.enrich(data, reports, remaining)
        data["unresolved"] = unresolved
        work = changes.prepare(ROOT, data, index, history)
        if strict and unresolved:
            raise ValueError("comparison unavailable")
        specs = {path: version((ROOT / path).read_text()) for path in data["headings"]} if not isolated else {}
        if not isolated:
            linked = {f["specInfo"][0] for f in data["features"] if f.get("specInfo")}
            data["explanationInputs"] = version([explain.PROMPT, explain.UNIT_PROMPT, explain.DIFF_PROMPT,
                                                 {path: specs[path] for path in linked}])
        work.extend(explain.prepare(data, explain.location(ROOT), specs))
        if requests is not None:
            requests.extend(work)
    if not interactive and not data["features"]:
        raise ValueError("missing approved features")
    if result is not None:
        result.update(data)
    return render(template, data)


def render(template, data):
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    if template.count("AX_DATA") != 1:
        raise ValueError("missing data slot")
    digest = hashlib.sha256((template + payload).encode()).hexdigest()
    return template.replace("AX_BUILD_ID", digest[:32]).replace("AX_DATA", payload)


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


def publish(html, history=None):
    changed = write_changed(TARGET, html)
    if history:
        file = changes.history_file(ROOT)
        file.parent.mkdir(exist_ok=True)
        write_changed(file, json.dumps(history, ensure_ascii=False, separators=(",", ":")))
    return changed


def committed_snapshot(saved, current):
    """Only reuse generation-time annotations from an unchanged, committed page."""
    if not any(d["title"] == "Git HEAD" and not d["items"] for d in current.get("diffs", [])):
        return False
    try:
        if saved != changes.git(ROOT, "cat-file", "blob", "HEAD:docs/code-map.html"):
            return False
        template = (HERE / "template.html").read_text()
        prefix = template.partition("AX_DATA")[0].replace("AX_BUILD_ID", "0" * 32)
        recorded, _ = json.JSONDecoder().raw_decode(saved.decode(), len(prefix))
        current["diffs"] = recorded["diffs"]
        for feature, original in zip(current["features"], recorded["features"]):
            for field in ("ai", "unitAI"):
                if field in original:
                    feature[field] = original[field]
        return render(template, current).encode() == saved
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError):
        return False


def check(html, current=None):
    if ROOT == Path("/work/repo"):
        revision = (HERE / "revision").read_text().strip()
        pins = json.loads((ROOT / "team/sandbox/map-pins.json").read_text())
        if pins["revision"] != revision or pins["html"] != hashlib.sha256(html.encode()).hexdigest():
            raise SystemExit("Code map does not match the reviewed snapshot")
        if version(snapshot(revision)) != revision:
            raise SystemExit("Code map inputs changed")
    saved = TARGET.read_bytes()
    if saved == html.encode():
        return
    if ROOT == Path("/work/repo") or current is None or not committed_snapshot(saved, current):
        raise SystemExit("Run python3 scripts/code-map/build.py to refresh docs/code-map.html")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--check-refs", action="store_true", help="Fail on unresolved catalog references without writing the map")
    args = parser.parse_args()
    if args.check_refs:
        try:
            build(strict=True)
        except ValueError as error:
            raise SystemExit(str(error)) from None
    elif args.check:
        current = {}
        check(build(result=current), current)
    else:
        history = {}
        publish(build(history=history), history)
