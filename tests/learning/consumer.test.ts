import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { exampleLesson } from './fixture.js';

const PACKAGES = ['contract', 'runtime', 'components-basic', 'components-math'];
const CONSUMER = `
import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import { createRegistry, validateLesson } from '@learning/contract';
import { createRuntime } from '@learning/runtime';
import { readFileSync } from 'node:fs';

const input = JSON.parse(readFileSync('lesson.json', 'utf8'));
const lesson = validateLesson(createRegistry([basicPlugin, mathPlugin]), input);
if (!lesson.ok) throw new Error(JSON.stringify(lesson.error));
const runtime = createRuntime(lesson.value.toLearner(), { onListenerError: console.error });
runtime.dispatch({ type: 'setVariable', variableId: 'base', value: 3 });
console.log(JSON.stringify(runtime.snapshot().observations));
`;

const consumer = mkdtempSync(path.join(tmpdir(), 'learning-consumer-'));

function run(command: string, args: readonly string[], cwd: string): string {
    return execFileSync(command, args, { cwd, encoding: 'utf8' });
}

/** 빌드한 패키지를 압축해 저장소 밖의 프로젝트에 설치한다. */
function installPackages(): void {
    run('pnpm', ['run', 'build'], process.cwd());
    for (const name of PACKAGES) {
        run('pnpm', ['pack', '--pack-destination', consumer], path.resolve('packages', name));
    }
    // 네트워크 없이 설치하도록 이미 설치된 Zod를 복사한다.
    cpSync('node_modules/zod', path.join(consumer, 'zod'), { recursive: true, dereference: true });
    const tarballs = PACKAGES.map((name) => [
        `@learning/${name}`,
        `file:./learning-${name}-0.1.0.tgz`,
    ]);
    const dependencies = { ...Object.fromEntries(tarballs), zod: 'file:./zod' } as object;
    writeFileSync(
        path.join(consumer, 'package.json'),
        JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies })
    );
    writeFileSync(path.join(consumer, 'lesson.json'), JSON.stringify(exampleLesson()));
    writeFileSync(path.join(consumer, 'main.js'), CONSUMER);
    run('pnpm', ['install', '--offline', '--ignore-workspace'], consumer);
}

beforeAll(installPackages, 120_000);
afterAll(() => {
    rmSync(consumer, { recursive: true, force: true });
});

it('LEARN-ENGINE-20 외부 프로젝트에 설치한 패키지로 수업을 실행한다', () => {
    expect(JSON.parse(run('node', ['main.js'], consumer))).toEqual({
        plot: {
            points: [
                { x: -1, y: 1 / 3 },
                { x: 2, y: 9 },
            ],
        },
    });
});

it('LEARN-ENGINE-20 설치 결과에 화면과 모델 라이브러리가 없다', () => {
    const installed = readdirSync(path.join(consumer, 'node_modules/.pnpm'))
        .filter((name) => name.includes('@'))
        .map((name) => name.replace(/^(@?[^@]+)@.*$/u, '$1'));
    expect(new Set(installed)).toEqual(
        new Set([...PACKAGES.map((name) => `@learning+${name}`), 'zod'])
    );
});

it('LEARN-ENGINE-20 배포 파일은 공개 진입점만 노출하고 저장소 경로를 남기지 않는다', () => {
    for (const name of PACKAGES) {
        const folder = path.join(consumer, 'node_modules/@learning', name);
        const manifest: unknown = JSON.parse(
            readFileSync(path.join(folder, 'package.json'), 'utf8')
        );
        expect(manifest).toHaveProperty('exports', {
            '.': { types: './dist/index.d.ts', default: './dist/index.js' },
        });
        expect(JSON.stringify(manifest)).not.toMatch(/"(?:workspace|catalog):/u);
    }
});

it('LEARN-ENGINE-20 네 패키지의 의존 방향에 순환이 없다', () => {
    const remaining = new Map(PACKAGES.map((name) => [name, learningPeers(name)]));
    while (remaining.size > 0) {
        const ready = [...remaining].filter(([, peers]) =>
            peers.every((peer) => !remaining.has(peer))
        );
        expect(ready, `순환 참조: ${[...remaining.keys()].join(', ')}`).not.toHaveLength(0);
        for (const [name] of ready) remaining.delete(name);
    }
});

function learningPeers(name: string): string[] {
    const { peerDependencies = {}, dependencies = {} } = JSON.parse(
        readFileSync(`packages/${name}/package.json`, 'utf8')
    ) as { peerDependencies?: object; dependencies?: object };
    return Object.keys({ ...dependencies, ...peerDependencies })
        .filter((dependency) => dependency.startsWith('@learning/'))
        .map((dependency) => dependency.slice('@learning/'.length));
}
