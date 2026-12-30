import { execFileSync } from 'node:child_process';
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { exampleLesson } from './fixture.js';

const ENGINE = ['contract', 'runtime', 'components-basic', 'components-math'];
const PACKAGES = [...ENGINE, 'authoring', 'llm-adapters', 'renderer-react', 'answer-http'];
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

/** 화면을 문자열로 바꾼다. JSX를 변환하지 않는 프로젝트이므로 createElement를 쓴다. */
const VIEW_CONSUMER = `
import { createAnswerClient } from '@learning/answer-http';
import { basicPlugin } from '@learning/components-basic';
import { basicViews } from '@learning/components-basic/react';
import { mathPlugin } from '@learning/components-math';
import { mathViews } from '@learning/components-math/react';
import { createRegistry, validateLesson } from '@learning/contract';
import { LearningView, createViewRegistry, openLessonSession } from '@learning/renderer-react';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const components = createRegistry([basicPlugin, mathPlugin]);
const lesson = validateLesson(components, JSON.parse(readFileSync('lesson.json', 'utf8')));
if (!lesson.ok) throw new Error(JSON.stringify(lesson.error));
const session = openLessonSession(lesson.value.toLearner().definition, {
    components,
    views: createViewRegistry([...basicViews, ...mathViews]),
    onError: console.error,
});
if (!session.ok) throw new Error(JSON.stringify(session.error));
const submitAnswer = createAnswerClient('/api/answers');
console.log(renderToStaticMarkup(createElement(LearningView, { session: session.value, submitAnswer })));
`;

const workspace = mkdtempSync(path.join(tmpdir(), 'learning-consumer-'));
/** 엔진만 쓰는 프로젝트 */
const consumer = path.join(workspace, 'engine');
/** 화면까지 쓰는 프로젝트 */
const viewConsumer = path.join(workspace, 'view');

function run(command: string, args: readonly string[], cwd: string): string {
    return execFileSync(command, args, { cwd, encoding: 'utf8' });
}

/**
 * 빌드한 패키지를 압축 파일로 저장소 밖의 프로젝트에 설치한다.
 *
 * @param libraries 네트워크 없이 설치하도록 저장소에서 복사할 외부 라이브러리
 */
function install(
    folder: string,
    packages: readonly string[],
    libraries: Readonly<Record<string, string>>,
    main: string
): void {
    mkdirSync(folder);
    const dependencies: Record<string, string> = {};
    for (const name of packages) {
        dependencies[`@learning/${name}`] = `file:../learning-${name}-0.1.0.tgz`;
    }
    for (const [name, source] of Object.entries(libraries)) {
        cpSync(source, path.join(folder, name), { recursive: true, dereference: true });
        dependencies[name] = `file:./${name}`;
    }
    writeFileSync(
        path.join(folder, 'package.json'),
        JSON.stringify({ name: 'consumer', private: true, type: 'module', dependencies })
    );
    writeFileSync(path.join(folder, 'lesson.json'), JSON.stringify(exampleLesson()));
    writeFileSync(path.join(folder, 'main.js'), main);
    run('pnpm', ['install', '--offline', '--ignore-workspace'], folder);
}

function installPackages(): void {
    run('pnpm', ['run', 'build:packages'], process.cwd());
    for (const name of PACKAGES) {
        run('pnpm', ['pack', '--pack-destination', workspace], path.resolve('packages', name));
    }
    const zod = 'node_modules/zod';
    install(consumer, ENGINE, { zod }, CONSUMER);
    const reactDom = realpathSync('node_modules/react-dom');
    const views = {
        zod,
        react: 'node_modules/react',
        'react-dom': reactDom,
        scheduler: path.join(reactDom, '../scheduler'),
    };
    install(viewConsumer, PACKAGES, views, VIEW_CONSUMER);
}

beforeAll(installPackages, 120_000);
afterAll(() => {
    rmSync(workspace, { recursive: true, force: true });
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
        new Set([...ENGINE.map((name) => `@learning+${name}`), 'zod'])
    );
});

it('LEARN-ENGINE-20 배포 파일은 공개 진입점만 노출하고 저장소 경로를 남기지 않는다', () => {
    const styles = { './styles.css': './styles.css' };
    const views = { './react': entry('react/index'), ...styles };
    const extra: Readonly<Record<string, typeof views | typeof styles>> = {
        'components-basic': views,
        'components-math': views,
        'renderer-react': styles,
    };
    for (const name of PACKAGES) {
        const folder = path.join(viewConsumer, 'node_modules/@learning', name);
        const manifest: unknown = JSON.parse(
            readFileSync(path.join(folder, 'package.json'), 'utf8')
        );
        const exports = { '.': entry('index'), ...extra[name] };
        expect(manifest).toHaveProperty('exports', exports);
        const files = Object.values(exports).flatMap((target) =>
            typeof target === 'string' ? [target] : Object.values(target)
        );
        for (const file of files) {
            expect(existsSync(path.join(folder, file)), `${name}의 ${file}`).toBe(true);
        }
        expect(JSON.stringify(manifest)).not.toMatch(/"(?:workspace|catalog):/u);
    }
});

it('LEARN-PREVIEW-20 외부 프로젝트에 설치한 화면 패키지로 수업을 HTML로 바꾼다', () => {
    const html = run('node', ['main.js'], viewConsumer);
    expect(html).toContain('<h1>밑이 바뀌면 그래프는 어떻게 달라질까?</h1>');
    expect(html).toContain('<data value="4">4</data>');
});

it('LEARN-ENGINE-20 LEARN-PREVIEW-20 패키지의 의존 방향에 순환이 없다', () => {
    const remaining = new Map(PACKAGES.map((name) => [name, learningPeers(name)]));
    while (remaining.size > 0) {
        const ready = [...remaining].filter(([, peers]) =>
            peers.every((peer) => !remaining.has(peer))
        );
        expect(ready, `순환 참조: ${[...remaining.keys()].join(', ')}`).not.toHaveLength(0);
        for (const [name] of ready) remaining.delete(name);
    }
});

/** 배포한 패키지의 진입점 하나 */
function entry(stem: string): { types: string; default: string } {
    return { types: `./dist/${stem}.d.ts`, default: `./dist/${stem}.js` };
}

function learningPeers(name: string): string[] {
    const { peerDependencies = {}, dependencies = {} } = JSON.parse(
        readFileSync(`packages/${name}/package.json`, 'utf8')
    ) as { peerDependencies?: object; dependencies?: object };
    return Object.keys({ ...dependencies, ...peerDependencies })
        .filter((dependency) => dependency.startsWith('@learning/'))
        .map((dependency) => dependency.slice('@learning/'.length));
}
