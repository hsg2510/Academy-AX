import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { dependencies, findCycles } from '../scripts/eslint/graph.js';
import { changes, duplicates } from '../scripts/eslint/duplicates.js';
import { ESLint } from 'eslint';
import { expect, test } from 'vitest';

async function rules(filePath: string, code: string): Promise<(string | null)[]> {
    const [result] = await new ESLint().lintText(code, { filePath });
    if (!result) throw new Error(filePath);
    expect(result.fatalErrorCount).toBe(0);
    return result.messages.map(({ ruleId }) => ruleId);
}

test('CODE-QUALITY-01 앱과 컴포넌트 경계를 실제 경로로 검사한다', async () => {
    const learn = 'apps/learn/lib/session.ts';
    expect(await rules(learn, "export { openSession } from '../../shared/session';")).toEqual([]);
    expect(
        await rules('apps/shared/session.ts', "export * from '../studio/lib/session';")
    ).toContain('academy/boundary');
    for (const code of [
        "export * from '../../studio/lib/session';",
        "import '@learning/llm-adapters';",
    ]) {
        expect(await rules(learn, code)).toContain('academy/boundary');
    }
    expect(await rules('apps/studio/app/new/page.tsx', "import '../studio';")).toEqual([]);
    expect(
        await rules('packages/components-basic/src/index.ts', "import '././react/index.js';")
    ).toContain('academy/boundary');
    expect(
        await rules('packages/components-basic/src/react/index.ts', "import '../index.js';")
    ).toEqual([]);
});

test('CODE-QUALITY-01 도메인 시계 의존과 단독 테스트 실행을 차단한다', async () => {
    const file = 'packages/runtime/src/index.ts';
    expect(await rules(file, 'Date.now();')).toContain('no-restricted-properties');
    expect(await rules(file, 'export const epoch = new Date(0);')).toEqual([]);
    expect(await rules(file, 'new Date();')).toContain('no-restricted-syntax');
    expect(await rules(file, 'Math.random();')).toContain('no-restricted-properties');
    expect(await rules(file, 'fetch("example");')).toContain('no-restricted-globals');
    const focused = "import {it, expect} from 'vitest'; it.only('abc',()=>{expect(1).toBe(1);});";
    expect(await rules('packages/contract/tests/define.test.ts', focused)).toContain(
        'no-restricted-properties'
    );
});

test('CODE-QUALITY-02 좁은 단언과 포트 메서드, 방치한 Promise를 거부한다', async () => {
    const file = 'packages/authoring/src/types.ts';
    const ids = await rules(
        file,
        'export interface BadPort { run(x: string): void } declare const x: unknown; export const y = x as string; void Promise.resolve();'
    );
    expect(ids).toContain('no-restricted-syntax');
    expect(ids).toContain('@typescript-eslint/no-unsafe-type-assertion');
    expect(ids).toContain('@typescript-eslint/no-floating-promises');
});

test('CODE-QUALITY-02 순환 경로를 보고하고 이미 본 공통 의존성은 허용한다', () => {
    const entry = 'packages/runtime/src/index.ts';
    const types = 'packages/runtime/src/types.ts';
    const files = new Map([
        [entry, "export type * from './types.js';"],
        [types, "import type { Example } from './index.js';"],
    ]);
    expect(findCycles(dependencies(files))).toEqual([[entry, types, entry]]);
    const graph = new Map([
        ['a', ['b', 'c']],
        ['b', ['c']],
        ['c', []],
    ]);
    expect(findCycles(graph)).toEqual([]);
    graph.set('c', ['b']);
    expect(findCycles(graph)).toEqual([['b', 'c', 'b']]);
});

test('CODE-QUALITY-03 줄 번호와 주석이 바뀌어도 같은 중복으로 비교한다', () => {
    const code = Array.from(
        { length: 20 },
        (_, i) => 'export const value' + String(i) + ' = ' + String(i) + ';'
    ).join('\n');
    const files = new Map([
        ['a.ts', code],
        ['b.ts', '// note\n' + code],
    ]);
    const before = duplicates(files);
    expect(before.size).toBeGreaterThan(0);
    files.set('a.ts', '\n' + code);
    expect(changes(before, duplicates(files))).toEqual({ added: 0, removed: 0 });
    files.delete('b.ts');
    expect(changes(before, duplicates(files))).toEqual({ added: 0, removed: before.size });
    expect(changes(duplicates(files), before)).toEqual({ added: before.size, removed: 0 });
});

const branches = (n: number) =>
    'export function f(x:boolean):boolean { return ' +
    Array.from({ length: n }, () => 'x').join(' && ') +
    '; }';
const blocks = (n: number) =>
    'export function f(x:boolean):void {' +
    'if(x){'.repeat(n) +
    'console.log(x);' +
    '}'.repeat(n) +
    '}';
const statements = (n: number) => 'export function f():void {' + 'console.log(1);'.repeat(n) + '}';

test('CODE-QUALITY-03 제품의 복잡도 10, 깊이 3, 구문 12 경계와 테스트 예외를 지킨다', async () => {
    const file = 'packages/runtime/src/index.ts';
    for (const [rule, make, limit] of [
        ['complexity', branches, 10],
        ['max-depth', blocks, 3],
        ['max-statements', statements, 12],
    ] as const) {
        expect(await rules(file, make(limit))).not.toContain(rule);
        expect(await rules(file, make(limit + 1))).toContain(rule);
        expect(
            await rules('packages/contract/tests/define.test.ts', make(limit + 1))
        ).not.toContain(rule);
    }
});

test('CODE-QUALITY-03 이미 추적 중인 60토큰 중복도 필수 검사에서 실패한다', () => {
    const cwd = mkdtempSync(path.join(tmpdir(), 'ax-duplicate-'));

    const run = () =>
        spawnSync(
            process.execPath,
            [
                '--import',
                import.meta.resolve('tsx'),
                path.resolve('scripts/eslint/check-duplicates.ts'),
            ],
            { cwd, encoding: 'utf8' }
        );
    try {
        execFileSync('git', ['init', '-q'], { cwd });
        const folder = path.join(cwd, 'apps', 'fixture');
        mkdirSync(folder, { recursive: true });
        const code = Array.from(
            { length: 10 },
            (_, index) => 'export const x' + String(index) + ' = 0;'
        ).join('\n');
        writeFileSync(path.join(folder, 'first.ts'), code);
        expect(run().status).toBe(0);
        writeFileSync(path.join(folder, 'second.ts'), code);
        execFileSync('git', ['add', 'apps'], { cwd });
        const result = run();
        expect(result.status).toBe(1);
        expect(result.stderr).toContain('first.ts:1');
        expect(result.stderr).toContain('second.ts:1');
    } finally {
        rmSync(cwd, { recursive: true, force: true });
    }
});
