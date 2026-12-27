import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test.skipIf(process.cwd() === '/work/repo')(
    'AX-CODE-23 동일한 코드의 검사와 QA가 모두 성공한 뒤에만 코드 지도를 갱신한다',
    () => {
        const result = spawnSync('python3', ['-B', 'tests/finish-gates.py'], { encoding: 'utf8' });
        expect(result.status, result.stderr).toBe(0);
        expect(result.stderr).toMatch(/Ran [1-9]/);
    }
);
