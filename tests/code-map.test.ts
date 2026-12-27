import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test('AX-CODE-03 코드 지도와 로컬 소스의 함수, 테스트, 연결이 일치한다', () => {
    const check = spawnSync('python3', ['scripts/code-map/build.py', '--check'], {
        encoding: 'utf8',
    });
    expect(check.status, check.stderr + check.stdout).toBe(0);
});

test('AX-CODE-06 AX-HERMES-07 지정 리비전의 사본으로만 코드 지도를 재현하고 변조를 거부한다', () => {
    const program = `
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, "scripts/code-map")
import build

revision = (build.HERE / "revision").read_text().strip()
from team.sandbox.source import snapshot
copy = snapshot(build.ROOT, engineering=True, support=True)
source = json.loads(copy[".ade/code-map/" + revision + ".json"])
if build.ROOT != Path("/work/repo") and build.local_source()["team/session.py"] != Path("team/session.py").read_text():
    raise AssertionError("missing working tree source")
if build.version(source) != revision or build.version({**source, "team/session.py":"edited"}) == revision:
    raise AssertionError("stale map version")
with TemporaryDirectory() as folder:
    folder = Path(folder).resolve()
    path = folder / (revision + ".json")
    path.write_text(json.dumps(source, ensure_ascii=False, sort_keys=True, separators=(",", ":")))
    if build.sandbox_snapshot(folder, revision) != source:
        raise AssertionError("source mismatch")
    path.write_text("{}")
    try:
        build.sandbox_snapshot(folder, revision)
    except ValueError:
        pass
    else:
        raise AssertionError("changed source accepted")
`;
    const check = spawnSync('python3', ['-B', '-c', program], { encoding: 'utf8' });
    expect(check.status, check.stderr + check.stdout).toBe(0);
});

test('AX-CODE-07 AX-CODE-10 AX-CODE-11 AX-CODE-12 AX-CODE-14 AX-CODE-15 AX-CODE-17 AX-CODE-18 파일 추가, 오류 복구, 동일 내용과 삭제를 처리한다', () => {
    const result = spawnSync('python3', ['-B', 'tests/code-map-watch.py'], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(0);
});
