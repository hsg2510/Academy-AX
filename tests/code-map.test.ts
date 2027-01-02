import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test('AX-CODE-03 코드 지도와 로컬 소스의 함수, 테스트, 연결이 일치한다', () => {
    const check = spawnSync(
        'python3',
        [
            '-B',
            '-c',
            `
import sys
sys.path.insert(0, "scripts/code-map")
import build
import tempfile
from pathlib import Path
page = build.build()
if str(build.ROOT) == "/work/repo":
    build.check(page)
else:
    with tempfile.TemporaryDirectory() as tmp:
        build.TARGET = Path(tmp).resolve() / "code-map.html"
        build.write_changed(build.TARGET, page)
        build.check(build.build())
`,
        ],
        {
            encoding: 'utf8',
        }
    );
    expect(check.status, check.stderr + check.stdout).toBe(0);
});

test('AX-CODE-06 AX-CODE-22 AX-HERMES-07 지정 리비전의 사본으로만 코드 지도를 재현하고 변조를 거부한다', () => {
    const program = `
import hashlib
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, "scripts/code-map")
import build

revision = (build.HERE / "revision").read_text().strip()
from team.sandbox.source import snapshot
copy = snapshot(build.ROOT, engineering=True, support=True)
if ".ade/code-map/" + revision + ".json" in copy:
    raise AssertionError("duplicate map source")
page = copy["docs/code-map.html"]
pins = json.loads(copy["team/sandbox/map-pins.json"])
source = json.loads(page.split('id="data">', 1)[1].split("</script>", 1)[0])
source = {**source["files"], **source["headings"]}
if build.ROOT != Path("/work/repo") and build.local_source()["team/session.py"] != Path("team/session.py").read_text():
    raise AssertionError("missing working tree source")
if build.version(source) != revision or build.version({**source, "team/session.py":"edited"}) == revision:
    raise AssertionError("stale map version")
with TemporaryDirectory() as folder:
    folder = Path(folder).resolve()
    path = folder / "code-map.html"
    path.write_text(page)
    if build.sandbox_snapshot(path, revision, pins) != source:
        raise AssertionError("source mismatch")
    prefix, payload = page.split('id="data">', 1)
    changed = prefix + 'id="data">' + payload.replace('"team/session.py":', '"team/edited.py":', 1)
    cases = [(page, dict(pins, revision="a"*64)), (page+" ", pins),
             (changed, dict(pins, html=hashlib.sha256(changed.encode()).hexdigest()))]
    for raw, candidate in cases:
        path.write_text(raw)
        try:
            build.sandbox_snapshot(path, candidate["revision"], candidate)
        except ValueError:
            pass
        else:
            raise AssertionError("changed source accepted")
`;
    const check = spawnSync('python3', ['-B', '-c', program], { encoding: 'utf8' });
    expect(check.status, check.stderr + check.stdout).toBe(0);
});

test('AX-CODE-03 AX-CODE-07 AX-CODE-10 AX-CODE-11 AX-CODE-12 AX-CODE-14 AX-CODE-15 AX-CODE-17 AX-CODE-18 AX-CODE-20 파일 추가, 오류 복구, 동일 내용과 삭제, 커밋 뒤 지도 검사를 처리한다', () => {
    const result = spawnSync('python3', ['-B', 'tests/code-map-build.py'], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
});

test('AX-CODE-24 AI 정의 갱신과 이름 변경, 삭제, 실패 복구를 검증한다', () => {
    if (process.cwd() === '/work/repo') return;
    const result = spawnSync('python3', ['-B', 'tests/code-map-sync.py'], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
});
