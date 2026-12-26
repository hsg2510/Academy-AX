import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';

test('ADE는 테스트 제목에 인수 조건 ID가 빠지면 완료를 차단한다', () => {
    const project = mkdtempSync(path.join(tmpdir(), 'academy-qa-'));
    const check = () =>
        spawnSync(
            process.execPath,
            ['.ade/tools/source/apps/cli/dist/index.js', 'qa', 'check', '--project', project],
            { encoding: 'utf8' }
        );
    try {
        mkdirSync(path.join(project, 'docs/specs'), { recursive: true });
        writeFileSync(path.join(project, 'sample.ts'), 'export const value = 1;');
        writeFileSync(
            path.join(project, 'docs/specs/sample.md'),
            `---
id: SAMPLE
title: 값 확인
status: ready
roles: [guest]
code: [sample.ts]
---

## 목적

검사 동작을 확인한다.

## 인수 조건

### SAMPLE-01 초기값

- 검증: unit
- 위험: 보통
- 조작: 값을 읽는다.
- 기대: 1이다.
`
        );
        const missing = check();
        expect(missing.status, missing.stderr).toBe(1);
        expect(missing.stdout).toContain('SAMPLE-01');
        writeFileSync(
            path.join(project, 'sample.test.ts'),
            `import {test, expect} from 'vitest';
import {value} from './sample';
test('SAMPLE-01', () => { expect(value).toBe(1); });`
        );
        const covered = check();
        expect(covered.status, covered.stderr).toBe(0);
        expect(JSON.parse(covered.stdout)).toMatchObject({ ready: true, counts: { tested: 1 } });
    } finally {
        rmSync(project, { recursive: true, force: true });
    }
});
