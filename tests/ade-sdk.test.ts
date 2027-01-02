import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    appendFileSync,
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

/** 공개 SDK 없이 배포된 공식 1.1.0. 내부 클라이언트가 있어도 쓰지 않아야 한다. */
const WITHOUT_SDK_PIN = {
    version: '1.1.0',
    sha256: 'f861504edafd218a2c31d623aa3a7232b13ea0926cea3a618f417e7c6dde18cd',
};
const NEWER = { version: '9.9.9', sha256: '1'.repeat(64) };
const REQUEST = { input: '설명', schema: { type: 'object' } };
const SENT = { ...REQUEST, effort: 'low', timeoutMs: 180_000 };
const FAILED = 'ADE 지도 요청 실패. 공급자 선택, 인증과 응답 형식을 확인하세요.\n';
const LOG = String.raw`import { appendFileSync } from 'node:fs';
const log = (entry) => appendFileSync(process.env.CALLS, JSON.stringify(entry) + '\n');
`;
const sdk = (body: string) =>
    `${LOG}log('loaded');
export const askStructured = async (request) => { log(request); ${body} };`;
const ANSWERS = sdk(`return { 0: { purpose: '저장' } };`);
const WITHOUT_SDK = `${LOG}log('loaded');
export const createAgent = () => null;`;
/** 호출하면 기록을 남기는 ADE의 내부 클라이언트. 지도는 어떤 경우에도 불러오지 않아야 한다. */
const internal = (name: string) => `${LOG}log('internal');
export class ${name} { ask(question, convert) { log(question); return convert({ from: '${name}' }); } }`;

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');

let root = '';
let calls = '';

beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'academy-sdk-'));
    calls = path.join(root, 'calls');
});
afterEach(() => {
    rmSync(root, { recursive: true, force: true });
});

/** 공식 실행기가 설치를 마칠 때 남기는 영수증과 같은 형식으로 대역을 설치한다. */
async function install(pin: typeof NEWER, files: Record<string, string>): Promise<string> {
    const runtime = path.join(root, 'home/runtime', pin.version);
    const tree = createHash('sha256');
    for (const name of Object.keys(files).toSorted()) {
        const content = files[name] ?? '';
        mkdirSync(path.dirname(path.join(runtime, name)), { recursive: true });
        writeFileSync(path.join(runtime, name), content);
        tree.update(JSON.stringify([name, false])).update(sha256(content));
    }
    const launcher: unknown = await import(pathToFileURL(path.resolve('.ade/ade.mjs')).href);
    const { lockDigest } = launcher as { lockDigest: (lock: string) => string };
    const lock = lockDigest(readFileSync('.ade/ade.lock.json', 'utf8'));
    writeFileSync(
        path.join(runtime, '.ade-runtime.json'),
        JSON.stringify({ ...pin, lock, tree: tree.digest('hex') })
    );
    mkdirSync(path.join(root, '.ade'));
    mkdirSync(path.join(root, 'scripts/code-map'), { recursive: true });
    for (const file of ['.ade/ade.mjs', '.ade/ade.lock.json', 'scripts/code-map/ade.ts']) {
        copyFileSync(file, path.join(root, file));
    }
    writeFileSync(path.join(root, '.ade/config.json'), JSON.stringify({ ade: pin }));
    return runtime;
}

const withInternals = (index: string) => ({
    'index.js': index,
    'package.json': '{"type":"module"}',
    'claude-cli/process.js': internal('ClaudeCli'),
    'codex-cli/process.js': internal('CodexCli'),
});

function ask(message: unknown = REQUEST, provider?: string) {
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/code-map/ade.ts')], {
        input: JSON.stringify(message),
        encoding: 'utf8',
        cwd: root,
        env: {
            PATH: process.env['PATH'],
            ADE_HOME: path.join(root, 'home'),
            CALLS: calls,
            ...(provider === undefined ? {} : { ADE_AI_PROVIDER: provider }),
        },
    });
    const log = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
    const entries = log.map((line): unknown => JSON.parse(line));
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, entries };
}

// 격리 환경의 사본에는 지도 연결 코드가 없다.
describe.skipIf(process.cwd() === '/work/repo')('ADE 공개 SDK', () => {
    test('AX-PROVIDER-04 AX-PROVIDER-05 공개 진입점만 있는 설치본에 공급자 없이 요청하고 답을 그대로 출력한다', async () => {
        await install(NEWER, { 'index.js': ANSWERS, 'package.json': '{"type":"module"}' });
        expect(ask()).toEqual({
            status: 0,
            stdout: '{"0":{"purpose":"저장"}}',
            stderr: '',
            entries: ['loaded', SENT],
        });
    });

    test.each([
        ['오류를 낸다', sdk(`throw new Error('모델의 답');`), ['loaded', SENT]],
        ['배열로 답한다', sdk('return [];'), ['loaded', SENT]],
        ['문자열로 답한다', sdk(`return '모델의 답';`), ['loaded', SENT]],
        ['값 없이 끝난다', sdk(''), ['loaded', SENT]],
        ['함수가 아니다', `${LOG}log('loaded'); export const askStructured = {};`, ['loaded']],
        ['undefined다', `${LOG}log('loaded'); export const askStructured = undefined;`, ['loaded']],
        ['불러오지 못한다', `${LOG}log('loaded'); throw new Error('모델의 답');`, ['loaded']],
    ])(
        'AX-PROVIDER-04 askStructured가 %s · 내부 클라이언트로 넘어가지 않는다',
        async (_, index, entries) => {
            await install(NEWER, withInternals(index));
            expect(ask()).toEqual({ status: 1, stdout: '', stderr: FAILED, entries });
        }
    );

    test.each([
        ['공식 1.1.0', WITHOUT_SDK_PIN],
        ['새', NEWER],
    ])(
        'AX-PROVIDER-04 SDK가 없는 %s 배포본이면 내부 클라이언트로 요청하지 않고 안내한다',
        async (_, pin) => {
            await install(pin, withInternals(WITHOUT_SDK));
            const { stderr, ...result } = ask();
            expect(result).toEqual({ status: 1, stdout: '', entries: ['loaded'] });
            expect(stderr).toContain('askStructured를 제공하는 버전을 고정하세요');
        }
    );

    test('AX-PROVIDER-04 설치한 뒤 바뀐 파일은 불러오지 않는다', async () => {
        const runtime = await install(NEWER, { 'index.js': ANSWERS });
        appendFileSync(path.join(runtime, 'index.js'), '\n');
        const { stderr, ...result } = ask();
        expect(result).toEqual({ status: 1, stdout: '', entries: [] });
        expect(stderr).toContain('node .ade/ade.mjs --version');
    });

    test.each([['claude'], ['codex'], ['unknown'], ['']])(
        'AX-PROVIDER-05 ADE_AI_PROVIDER 값 "%s"을 SDK에 그대로 전달한다',
        async (provider) => {
            const known = `if (!['claude', 'codex'].includes(request.provider)) throw new Error();`;
            await install(NEWER, withInternals(sdk(`${known} return {};`)));
            const { status, entries } = ask(REQUEST, provider);
            expect(entries).toEqual(['loaded', { ...SENT, provider }]);
            expect(status).toBe(['claude', 'codex'].includes(provider) ? 0 : 1);
        }
    );

    test.each([
        ['객체가 아닌 요청', [], 1],
        ['빈 input', { ...REQUEST, input: '' }, 1],
        ['숫자 input', { ...REQUEST, input: 1 }, 1],
        ['객체가 아닌 schema', { ...REQUEST, schema: [] }, 1],
        ['65536바이트를 넘는 input', { ...REQUEST, input: '가'.repeat(21_846) }, 1],
        ['65536바이트 input', { ...REQUEST, input: 'x'.repeat(65_536) }, 0],
    ])('AX-PROVIDER-05 %s의 종료 코드를 확인한다', async (_, message, status) => {
        await install(NEWER, { 'index.js': ANSWERS, 'package.json': '{"type":"module"}' });
        const result = ask(message);
        expect(result.status).toBe(status);
        expect(result.entries.length > 0).toBe(status === 0);
    });
});
