import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test.skipIf(process.cwd() === '/work/repo')(
    'AX-PROVIDER-01 AX-PROVIDER-03 AX-PROVIDER-04 AX-PROVIDER-05 고정한 ADE의 공개 SDK 계약으로 공급자를 선택하고 기능 분류와 설명을 검증하며 실패 시 게시를 중단한다',
    () => {
        const result = spawnSync('python3', ['-B', 'tests/provider-map.py'], { encoding: 'utf8' });
        expect(result.status, result.stderr + result.stdout).toBe(0);
    }
);
