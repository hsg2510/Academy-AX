"""Exercise one-shot map generation in a disposable checkout."""


import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def committed_map(source, temp):
    """AX-CODE-03 AX-CODE-17 Check the saved map across commits in a real Git repository."""
    repo = temp / "repo"
    shutil.copytree(source, repo)
    template = Path("scripts/code-map/template.html").read_text()
    (repo / "scripts/code-map/template.html").write_text(template)
    (repo / ".gitignore").write_text(".ade/\n")
    page = repo / "docs/code-map.html"
    impl = repo / "team/example.py"
    env = {key: value for key, value in os.environ.items() if not key.startswith("GIT_")}
    env.update(HOME=str(temp), GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_SYSTEM=os.devnull, GIT_CONFIG_NOSYSTEM="1")

    def git(*args):
        subprocess.run(["git", "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", *args],
                       cwd=repo, env=env, check=True, capture_output=True)

    def commit(*paths):
        git("add", "--", *paths)
        git("commit", "-q", "-m", "fixture")

    def run(*args):
        return subprocess.run([sys.executable, "-B", "scripts/code-map/build.py", *args],
                              cwd=repo, env=env, capture_output=True, text=True)

    def generate():
        result = run()
        assert result.returncode == 0, result.stderr
        return page.read_bytes()

    def check(accepted, situation):
        before = page.read_bytes()
        result = run("--check")
        assert (result.returncode == 0) == accepted, situation + ": " + result.stderr
        assert "Traceback" not in result.stderr, situation + ": " + result.stderr
        assert page.read_bytes() == before, situation

    def head_changes():
        payload = page.read_text().split('id="data">', 1)[1].split("</script>", 1)[0]
        diffs = [diff for diff in json.loads(payload)["diffs"] if diff["title"] == "Git HEAD"]
        assert len(diffs) == 1
        return {key: item["kind"] for key, item in diffs[0]["items"].items()}

    git("init", "-q", "--template=")
    commit(".")
    saved = generate()
    check(True, "fresh map")
    commit("docs/code-map.html")
    check(True, "map-only commit")

    (repo / "README.md").write_text("unrelated")
    commit("README.md")
    check(True, "unrelated commit")
    assert generate() == saved, "regeneration after unrelated commit"

    impl.write_text(impl.read_text().replace("pass", "return 42"))
    check(False, "changed team source")
    saved = generate()
    assert head_changes() == {"example.helper": "modified"}
    check(True, "regenerated map")
    commit("team/example.py", "docs/code-map.html")
    assert head_changes() == {"example.helper": "modified"}
    check(True, "source and map commit")
    (repo / ".ade/code-map-history.json").unlink()
    check(True, "no local comparison history")

    def forge(text, old, new):
        """Alter the embedded data and give it a matching build ID."""
        prefix, suffix = template.split("AX_DATA")
        payload = text[len(prefix.replace("AX_BUILD_ID", "0" * 32)):-len(suffix)]
        edited = payload.replace(old, new)
        assert edited != payload
        pages = [template.replace("AX_BUILD_ID", hashlib.sha256((template + value).encode()).hexdigest()[:32])
                 .replace("AX_DATA", value) for value in (payload, edited)]
        assert pages[0] == text
        return pages[1]

    html = saved.decode()
    tampered = {
        "build ID": re.sub(r'content="ax-[0-9a-f]{32}"', 'content="ax-' + "0" * 32 + '"', html),
        "template": html.replace("</body>", "<p>edited</p></body>"),
        "embedded source": html.replace("return 42", "return 43"),
        "embedded difference": html.replace('"kind":"modified"', '"kind":"removed"'),
        "embedded source with matching build ID": forge(html, "return 42", "return 43"),
        "embedded difference with matching build ID": forge(html, '"kind":"modified"', '"kind":"removed"'),
    }
    for situation, text in tampered.items():
        assert text != html, situation
        page.write_text(text)
        check(False, "tampered " + situation)
    page.write_bytes(saved)
    check(True, "restored map")

    impl.write_text(impl.read_text().replace("42", "55"))
    commit("team/example.py")
    check(False, "source-only commit")


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    config = root / "scripts/code-map"
    config.mkdir(parents=True)
    for script in ("build.py", "narrative.py", "flows.py", "explain.py", "changes.py"):
        shutil.copyfile("scripts/code-map/" + script, config / script)
    (config / "template.html").write_text('<meta content="ax-AX_BUILD_ID">\nAX_DATA')
    (config / "revision").write_text("fixture")
    (root / "docs/specs").mkdir(parents=True)
    (root / "docs/specs/sample.md").write_text("### TEST-01 설명")
    (root / "team/roles").mkdir(parents=True)
    for name in ("secretary", "product", "ux", "engineering", "research", "policy"):
        (root / "team/roles" / (name + ".md")).write_text(name)
    (root / "team/roles/config.yaml").write_text("a: 1")
    (root / "team/skills/ax-work").mkdir(parents=True)
    (root / "team/skills/ax-work/SKILL.md").write_text("sample")
    (root / "team/sandbox").mkdir()
    (root / "team/sandbox/map-pins.json").write_text("{}")
    case = dict(id="sample", title="보기", summary="요약", state="상태", failure="실패", nodes=[[-1, "example.run", "시작", "설명"]],
                tests=["example.test_run"], spec="TEST-01")
    (config / "core.json").write_text(json.dumps([case,dict(case,id="second",nodes=[[-1,"example.helper","기능","설명"]])]))
    for name in ("knowledge", "special"):
        (config / (name + ".json")).write_text("[]")
    impl = root / "team/example.py"
    code = "def run(): helper()\ndef helper(): pass\ndef test_run(): run()"
    impl.write_text(code)
    with tempfile.TemporaryDirectory() as folder:
        committed_map(root, Path(folder).resolve())
    def data():
        return json.loads(page.read_text().split("\n", 1)[1])
    page = root / "docs/code-map.html"
    css = root / "docs/code-map.live.css"
    extra = root / "team/map_example.py"
    pins = root / "team/sandbox/map-pins.json"
    before = pins.read_bytes()

    def cli(*args):
        return subprocess.run([sys.executable, "-IB", str(config / "build.py"), *args],
                              capture_output=True, text=True)

    def rebuild():
        result = cli()
        assert result.returncode == 0, result.stderr

    options = cli("--help").stdout
    assert "--watch" not in options and "--ai" not in options
    rebuild()
    assert not css.exists()
    original = page.read_bytes()
    stamp = page.stat().st_mtime_ns
    extra.write_text("def broken(")
    assert cli().returncode != 0
    assert page.stat().st_mtime_ns == stamp
    extra.write_text("def new_function(): return 1")
    assert page.read_bytes() == original
    assert cli("--check").returncode != 0
    rebuild()
    assert b"map_example.new_function" in page.read_bytes()
    def discovered():
        return {f["title"]: f for f in data()["features"] if f.get("auto")}
    assert "map_example.new_function" in discovered()
    assert data()["diffs"][0]["items"]["map_example.new_function"]["kind"] == "added"
    extra.write_text("raise AssertionError()\ndef _inner(): return 1\nclass Box:\n    async def save(self): return _inner()\ndef test_save(): pass")
    rebuild()
    assert "map_example.Box.save" in discovered()
    assert list(discovered()) == ["map_example.Box.save"]
    assert discovered()["map_example.Box.save"]["nodes"][1][1] == "map_example._inner"
    def helper(multiplier):
        extra.write_text(f"def _inner(x):\n    result = x * {multiplier}\n    return result\nclass Box:\n    async def save(self): return _inner(2)")
    for factor in [23, 37]:
        helper(factor)
        rebuild()
        assert f"x * {factor}" in discovered()["map_example.Box.save"]["summary"]
    stamp = page.stat().st_mtime_ns
    extra.touch()
    rebuild()
    assert page.stat().st_mtime_ns == stamp
    extra.unlink()
    rebuild()
    assert not discovered()
    assert data()["diffs"][0]["items"]["map_example.Box.save"]["kind"] == "removed"
    original = page.read_bytes()
    assert data()["calls"]["example.run"] == ["example.helper"]
    page.write_text("stale")
    rebuild()
    assert page.read_bytes() == original
    core = config / "core.json"
    saved = core.read_text()
    core.write_text(json.dumps([dict(case, title=None)]))
    assert cli().returncode != 0
    assert page.read_bytes() == original
    core.write_text(saved)
    rebuild()
    updated = code.replace("pass", "return 42")
    impl.write_text(updated)
    rebuild()
    assert "return 42" in data()["files"]["team/example.py"]
    diff = data()["diffs"][0]
    assert list(diff["items"]) == ["example.helper"]
    assert diff["features"]["second"]["direct"] == ["example.helper"]
    assert diff["features"]["sample"]["impact"]["example.run"] == ["example.run","example.helper"]
    assert "sample" in diff["features"]["second"]["others"]
    impl.write_text("\n" + updated)
    rebuild()
    assert data()["symbols"]["example.run"][1] == 2
    assert data()["diffs"][0] == diff
    impl.write_text("def run(x):\n    if x > 7: raise ValueError('high')\n    return 42\ndef helper(): pass\ndef test_run(): run()\ndef export(): return run(1)")
    rebuild()
    assert "example.export" in data()["symbols"]
    assert "example.export" in data()["features"][0]["linked"]
    assert "example.export" not in discovered()
    for limit in (7, 9):
        if limit == 9:
            impl.write_text(impl.read_text().replace("> 7", "> 9").replace("42", "55").replace("ValueError", "TypeError"))
            rebuild()
            assert "TypeError" in data()["features"][0]["failure"]
            change = data()["diffs"][0]["items"]["example.run"]
            assert "7" in change["before"] and "9" in change["after"]
        feature = data()["features"][0]
        for text in (feature["summary"], feature["nodes"][0][3]):
            assert all(value in text for value in (("> 7", "42", "ValueError") if limit == 7 else ("> 9", "55", "TypeError"))), text
    impl.write_text(code.replace("helper", "renamed"))
    rebuild()
    assert "example.renamed" in data()["symbols"]
    assert data()["calls"]["example.run"] == ["example.renamed"]
    assert data()["unresolved"][0]["title"] == "보기"
    assert not discovered()
    assert "example.renamed" in data()["features"][0]["linked"]
    assert data()["features"][0]["nodes"][-1][4].startswith("직접 호출")
    extra.write_text("from .example import run as start\ndef relay(): return start()")
    rebuild()
    assert "map_example.relay" in data()["symbols"]
    assert data()["calls"]["map_example.relay"] == ["example.run"]
    assert "map_example.relay" in data()["features"][0]["linked"]
    extra.write_text("def encode(value): return str(value)\ndef export(value): return encode(value)")
    rebuild()
    assert "map_example.export" in data()["symbols"]
    assert list(discovered()) == ["map_example.export"]
    assert discovered()["map_example.export"]["nodes"][1][1] == "map_example.encode"
    assert pins.read_bytes() == before

    extra.unlink()
    impl.write_text("def run(): pass\ndef child(): pass\ndef leaf(): pass")
    partial = dict(case, resources=["team/roles/product.md"], nodes=[
        [-1, "example.run", "시작", "설명"],
        [0, "example.middle", "중간", "설명"],
        [1, "example.child", "하위", "설명", "없어진 조건"],
        [2, "example.leaf", "끝", "설명"],
    ])
    core.write_text(json.dumps([partial]))
    (root / "docs/specs/sample.md").unlink()
    (root / "team/roles/product.md").unlink()
    (root / "team/skills/ax-work/SKILL.md").unlink()
    result = cli()
    assert result.returncode == 0, result.stderr
    assert cli("--check").returncode == 0
    report = cli("--check-refs")
    assert report.returncode != 0 and "example.middle" in report.stderr
    assert set(data()["unresolved"][0]["missing"]) == {
        "example.middle", "example.test_run", "TEST-01", "team/roles/product.md"}
    flow = data()["features"][0]
    assert flow["id"] == "sample" and not flow.get("specInfo") and not flow["tests"]
    assert not flow.get("resources") and [node[0] for node in flow["nodes"]] == [-1,-1,1]
    assert "없어진 조건" not in str(flow["nodes"])
    impl.write_text("def child(): pass\ndef leaf(): pass")
    assert cli("--check").returncode != 0
    assert cli().returncode == 0
    assert [node[0] for node in data()["features"][0]["nodes"]] == [-1,0]
    partial["nodes"][1][0] = 20
    core.write_text(json.dumps([partial]))
    assert cli().returncode != 0

sys.path.insert(0, "scripts/code-map")
import explain

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    cache = root / "ai.json"
    def feature():
        return dict(id="sample", title="등록", nodes=[[-1, "example.run", "등록 요청", ""]])
    def plan(value):
        data = dict(features=[feature()], files={"team/example.py":f'def run(x): return save(x, "private-token", {value})'},
                    symbols={"example.run":["team/example.py", 1, 1]})
        work = explain.prepare(data, cache)
        return data["features"][0], work
    initial, old = plan(7)
    assert "private-token" not in json.dumps(old)
    assert "save" in json.dumps(old)
    assert "ai" not in initial
    valid = dict(purpose="새로 받은 요청을 저장합니다.", process="입력값을 저장 함수에 전달하고 처리 결과를 돌려줍니다.")
    def succeed(batch):
        return json.dumps({key: valid for key in batch})
    assert explain.generate(cache, old, succeed)
    assert plan(7) == (dict(feature(), ai=valid), [])
    changed, new = plan(9)
    assert "ai" not in changed and new != old
    assert not explain.generate(cache, new, lambda _: "invalid")
    assert "ai" not in plan(9)[0]
    assert explain.generate(cache, new, succeed)
    assert plan(9)[0]["ai"] == valid

    grouped = feature()
    grouped["nodes"][0].append("업무 연관 · 저장")
    grouped["linked"] = {"example.run":"저장"}
    data = dict(features=[grouped], files={"team/example.py":"def run(x): return save(x)"},
                symbols={"example.run":["team/example.py", 1, 1]})
    requests = explain.prepare(data, cache)
    assert len(requests) == 2
    assert explain.generate(cache, requests, succeed)
    assert explain.prepare(data, cache) == []
    assert grouped["unitAI"]["저장"] == valid

    def private(value):
        current = dict(features=[feature()], files={"team/example.py":f"def run(x): return _gate(x)\ndef _gate(x): return x > {value}"},
                       symbols={"example.run":["team/example.py",1,1],"example._gate":["team/example.py",2,2]},
                       calls={"example.run":["example._gate"]})
        return explain.prepare(current, cache)
    assert private(3) != private(8)
    tasks = private(3) + private(8)
    assert explain.generate(cache, tasks, lambda _: json.dumps({"0":valid,"1":{}}))
    assert private(3) == [] and private(8)

import flows

runtime = {"runtime":{}}
assert flows.area("runtime.RunTrace.record", runtime)[1] == "실행 오류 기록"
assert flows.area("runtime.shared", runtime)[1] == "공유 맥락 정리"
assert flows.area("runtime.Other.record", runtime) is None

import changes
import build

def sample(text):
    source = {"team/example.py":text}
    data = build.index(source, True)
    data["features"] = [feature()]
    return changes.frame(data, build.version(source))

def compare(a,b):
    return changes.compare(a,b,"직전 생성",{"sample":feature()})

a = sample("LIMIT = 3\ndef run(x): return x > LIMIT")
b = sample("LIMIT = 5\ndef run(x): return x > LIMIT")
delta = compare(a,b)
assert delta["features"]["sample"]["impact"]["example.run"] == ["example.run","team/example.py"]
base = sample("def run(x): return 1")
body = "def run(x):\n    a,b,c,d,e=1,2,3,4,5\n    foo(); bar(); baz(); spam(); eggs()\n    return "
one = compare(base, sample(body + "'private-literal'"))
two = compare(base, sample(body + "'altered-literal'"))
assert one["items"]["example.run"]["after"] == two["items"]["example.run"]["after"]
key, job = changes.jobs([one], {"sample":feature()}, {})[0]
assert "private-literal" not in json.dumps(job)
assert changes.jobs([two], {"sample":feature()}, {key:valid})
assert changes.jobs([one], {"sample":feature()}, {key:valid}) == []
assert one["features"]["sample"]["ai"] == valid
