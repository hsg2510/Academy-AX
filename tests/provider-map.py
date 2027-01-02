"""Exercise the map with the public SDK of the pinned ADE. Its model is a credential-free double."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from unittest.mock import patch

sys.path.insert(0, "scripts/code-map")
import build
import explain
import sync

ADAPTER = Path("scripts/code-map/ade.ts").resolve()
PROJECT = Path(".ade").resolve()
ADE_HOME = Path(os.environ.get("ADE_HOME") or Path.home() / ".ade").resolve()
RUNTIME = ADE_HOME / "runtime" / json.loads((PROJECT / "config.json").read_text())["ade"]["version"]


def rejected(message, adapter=ADAPTER):
    """Return what the adapter reports after it has refused a request."""
    result = subprocess.run(["node", str(adapter)], input=json.dumps(message), capture_output=True, text=True)
    assert result.returncode == 1 and not result.stdout, "invalid request accepted"
    return result.stderr


def project_copy(root, **pin):
    """Copy the adapter into a project whose pin differs from the real one."""
    (root / "scripts/code-map").mkdir(parents=True)
    (root / ".ade").mkdir()
    for name in ("ade.mjs", "ade.lock.json"):
        shutil.copy(PROJECT / name, root / ".ade" / name)
    config = json.loads((PROJECT / "config.json").read_text())
    config["ade"].update(pin)
    (root / ".ade/config.json").write_text(json.dumps(config))
    return Path(shutil.copy(ADAPTER, root / "scripts/code-map/ade.ts"))


with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    build.ROOT = root
    build.HERE = root / "scripts/code-map"
    build.TARGET = root / "docs/code-map.html"
    explain.STATE = root
    build.HERE.mkdir(parents=True)
    (root / "docs/specs").mkdir(parents=True)
    (root / "team").mkdir()
    (build.HERE / "template.html").write_text(
        '<meta content="ax-AX_BUILD_ID"><script type="application/x-map" id="data">AX_DATA</script>')
    for group in sync.GROUPS:
        (build.HERE / (group + ".json")).write_text("[]")
    source = root / "team/demo.py"
    source.write_text("def save(x): return x + 'private-literal'")
    (root / "node").symlink_to(shutil.which("node"))
    log = root / "calls"
    stub = root / "model.mjs"
    # 실제 SDK에 이미 취소한 요청을 먼저 보내 요청 형식만 검사한다. 통과한 요청에만 대역이 답한다.
    stub.write_text("""
import {appendFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
const sdk = 'SDK_URL';
globalThis.askDouble = async (real, request) => {
    const provider = request.provider ?? 'claude';
    const refusal = await real({...request, signal: AbortSignal.abort()}).then(() => 'answered', error => error.message);
    if (refusal !== provider.toUpperCase() + '_CANCELLED') throw Error(refusal);
    appendFileSync(new URL('calls', import.meta.url), JSON.stringify(request) + '\\n');
    if (process.env.FAIL === 'exit') throw Error('mock failure');
    const classification = request.schema.properties[0].properties.group;
    const answer = classification
        ? {title:'자료 저장',group:'core'}
        : {purpose:'자료를 저장해 다시 사용합니다.',process:'입력된 자료를 확인한 후 저장 결과를 돌려줍니다.'};
    if (process.env.FAIL === 'shape') return {0:{purpose:'부족'}};
    return Object.fromEntries(request.schema.required.map(key => [key, answer]));
};
registerHooks({
    load(url, context, next) {
        if (url !== sdk) return next(url, context);
        return {format: 'module', shortCircuit: true, source: `
            import {askStructured as real} from '${sdk}?real';
            export const askStructured = request => askDouble(real, request);`};
    },
});
""".replace("SDK_URL", (RUNTIME / "index.js").as_uri()))

    def calls():
        return [json.loads(line) for line in log.read_text().splitlines()]

    with patch.dict(os.environ, clear=True, HOME=temp, PATH=temp, ADE_HOME=str(ADE_HOME),
                    NODE_OPTIONS="--import=" + stub.as_uri()), \
            patch.object(sync, "formatted", json.dumps):
        sync.refresh(lambda: None)
        classification, explanation = calls()
        for request in (classification, explanation):
            assert request.keys() == {"input", "schema", "effort", "timeoutMs"}, "provider must be left to the SDK"
            assert (request["effort"], request["timeoutMs"]) == ("low", 180_000)
        for request, names in ((classification, ["title", "group"]), (explanation, ["purpose", "process"])):
            schema = request["schema"]
            assert schema["required"] == ["0"] and not schema["additionalProperties"]
            item = schema["properties"]["0"]
            assert item["required"] == names and not item["additionalProperties"]
        assert classification["schema"]["properties"]["0"]["properties"]["group"]["enum"] == list(sync.GROUPS)
        metadata = build.HERE / "core.json"
        saved = build.TARGET.read_bytes(), metadata.read_bytes()
        assert json.loads(saved[1])[0]["title"] == "자료 저장"
        assert "자료를 저장해 다시 사용합니다." in saved[0].decode()
        assert "private-literal" not in log.read_text()
        log.unlink()
        sync.refresh(lambda: None)
        assert not log.exists(), "unchanged work bypassed the cache"
        source.write_text("def save(x): return str(x)")
        os.environ["ADE_AI_PROVIDER"] = "codex"
        answers = json.loads(explain.request({"0": {}, "1": {}}))
        assert set(answers) == {"0", "1"}
        assert calls()[0]["provider"] == "codex"
        assert calls()[0]["schema"]["required"] == ["0", "1"]
        log.unlink()
        os.environ["ADE_AI_PROVIDER"] = "unknown"
        try:
            explain.request({"0": {}})
        except subprocess.CalledProcessError:
            pass
        else:
            raise AssertionError("unknown provider accepted")
        assert not log.exists()
        os.environ["ADE_AI_PROVIDER"] = "claude"
        # SDK가 받지 않는 스키마는 모델에 보내기 전에 거부된다.
        assert "ADE 지도 요청 실패" in rejected(dict(input="설명", schema=dict(type="array")))
        assert not log.exists()
        valid = dict(input="설명", schema={})
        for message in ([], dict(valid, input=""), dict(valid, input=1), dict(valid, schema=[]),
                        dict(valid, input="x" * (64 * 1024 + 1))):
            assert "ADE 지도 요청 실패" in rejected(message)
        # 고정값과 다른 설치본은 불러오지 않고, 없는 설치본은 지도 요청 중에 설치하지 않는다.
        assert "ade.mjs --version" in rejected(valid, project_copy(root / "other", sha256="0" * 64))
        empty = root / "empty"
        empty.mkdir()
        with patch.dict(os.environ, ADE_HOME=str(empty)):
            assert "ade.mjs --version" in rejected(valid)
        assert not list(empty.iterdir())
        assert not log.exists(), "refused request reached a provider"
        for failure in ("exit", "shape"):
            os.environ["FAIL"] = failure
            try:
                sync.refresh(lambda: None)
            except ValueError:
                pass
            else:
                raise AssertionError("invalid provider response published")
            assert saved == (build.TARGET.read_bytes(), metadata.read_bytes())
            assert {call["provider"] for call in calls()} == {"claude"}
            log.unlink()
