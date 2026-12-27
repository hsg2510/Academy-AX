"""Validate the same synchronization path with disposable inputs and a local AI stub."""
import json
import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, "scripts/code-map")
import build
import sync

with tempfile.TemporaryDirectory() as temp:
    root = Path(temp).resolve()
    here = root / "scripts/code-map"
    build.ROOT, build.HERE, build.TARGET = root, here, root / "docs/code-map.html"
    here.mkdir(parents=True)
    (root / "team").mkdir()
    (root / "docs/specs").mkdir(parents=True)
    (here / "template.html").write_text('<meta content="ax-AX_BUILD_ID"><script type="application/x-map" id="data">AX_DATA</script>')
    spec = root / "docs/specs/demo.md"
    spec.write_text("### AX-DEMO-01 저장\n- 기대: 자료 저장")
    for group in ("core","special","knowledge"):
        (here / (group + ".json")).write_text("[]")
    source = root / "team/demo.py"
    source.write_text("def _inner(x): return x + 'private-literal'\ndef save(x): return _inner(x)\ndef test_save(): save(1) # AX-DEMO-01")
    def answer(batch):
        assert "private-literal" not in json.dumps(batch)
        return json.dumps({k: dict(purpose="자료를 저장해 다시 사용합니다.", process="입력된 자료를 확인한 후 저장 결과를 돌려줍니다.") for k in batch})
    def catalog():
        return json.loads((here / "core.json").read_text())
    def run(complete=answer):
        sync.refresh(lambda: None, complete, lambda batch: {k:dict(group="core",title="자료 저장") for k in batch})
    with patch.object(build.explain, 'STATE', root):
        run()
        original = catalog()[0]
        assert original["nodes"][0][1] == "demo.save" and "저장" in original["summary"]
        assert original["tests"] == ["demo.test_save"]
        assert original["spec"] == "AX-DEMO-01"
        assert original["nodes"][1][:2] == [0, "demo._inner"]
        first = build.TARGET.read_bytes()
        run(lambda _: (_ for _ in ()).throw(AssertionError("unneeded AI")))
        assert first == build.TARGET.read_bytes()
        with patch.object(build, "check", side_effect=ValueError("final check")):
            try:
                run()
            except ValueError as exc:
                assert str(exc) == "final check"
            else:
                raise AssertionError("validation skipped")
        assert build.TARGET.read_bytes() == first
        bad = catalog()
        bad[0]["nodes"][0][1] = "demo.typo"
        try:
            sync.reconcile(dict(core=bad,knowledge=[],special=[]), build.local_source())
        except ValueError as exc:
            assert "demo.typo" in str(exc)
        else:
            raise AssertionError("invalid reference pruned")
        source.write_text(source.read_text().replace("save","persist"))
        try:
            run(lambda _: "invalid")
        except ValueError:
            pass
        else:
            raise AssertionError("invalid AI accepted")
        assert build.TARGET.read_bytes() == first and catalog() == [original]
        run()
        assert catalog()[0]["id"] == original["id"]
        assert catalog()[0]["nodes"][0][1] == "demo.persist"
        assert catalog()[0]["tests"] == ["demo.test_persist"]
        assert build.build(strict=True) == build.TARGET.read_text()
        source.write_text(source.read_text().replace("persist(1)", "pass"))
        run()
        assert catalog()[0]["tests"] == [] and not catalog()[0]["spec"]
        source.write_text("")
        run()
        assert not catalog()
