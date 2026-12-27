"""Exercise the installed ADE clients with a disposable, credential-free model double."""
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
    clients = Path(".ade/tools/source/packages/adapters").resolve()
    stub = root / "model.mjs"
    stub.write_text(f"""
import {{appendFileSync}} from 'node:fs';
import {{ClaudeCli}} from '{(clients / "claude-cli/dist/process.js").as_uri()}';
import {{CodexCli}} from '{(clients / "codex-cli/dist/process.js").as_uri()}';
for (const [provider, Client] of [['claude',ClaudeCli], ['codex',CodexCli]]) {{
    Client.prototype.ask = async (question, convert) => {{
        appendFileSync(new URL('calls', import.meta.url),JSON.stringify({{provider,...question}})+'\\n');
        if (process.env.FAIL === 'exit') throw Error('mock failure');
        const classification = question.schema.properties[0].properties.group;
        const answer = classification
            ? {{title:'자료 저장',group:'core'}}
            : {{purpose:'자료를 저장해 다시 사용합니다.',process:'입력된 자료를 확인한 후 저장 결과를 돌려줍니다.'}};
        return convert(process.env.FAIL === 'shape' ? {{0:{{purpose:'부족'}}}} : {{0:answer}});
    }};
}}
""")
    def calls():
        return [json.loads(line) for line in log.read_text().splitlines()]

    with patch.dict(os.environ, clear=True, HOME=temp, PATH=temp, NODE_OPTIONS="--import=" + stub.as_uri()), \
            patch.object(sync, "formatted", json.dumps):
        sync.refresh(lambda: None)
        classification, explanation = calls()
        assert classification["provider"] == explanation["provider"] == "claude"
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
        explain.request({"0": {}, "1": {}})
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
