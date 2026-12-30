import { createAuthoring } from '@learning/authoring';
import { createCodexGeneration } from '@learning/llm-adapters';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { selectGeneration } from '../../apps/studio/lib/select-generation.js';
import { registry, valid } from './fixture.js';

const TEXT = '수업을 고쳐줘';
const lesson = valid(example);
const RAISE_MAX = {
    type: 'updateVariable',
    variableId: 'base',
    changes: { initial: null, min: null, max: 5, step: null },
};

/** Codex가 받은 내용 */
interface Received {
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly folder: string;
    readonly files: readonly string[];
    readonly input: string;
    readonly schema: unknown;
}

let bin = '';
beforeEach(() => {
    bin = mkdtempSync(path.join(tmpdir(), 'fake-codex-'));
});
afterEach(() => {
    rmSync(bin, { recursive: true, force: true });
});

/** `PATH`에 Codex 대신 실행할 파일을 둔다. */
function install(script: string): void {
    const source = `#!${process.execPath}\nconst fs = require('node:fs');\n${script}\n`;
    writeFileSync(path.join(bin, 'codex'), source, { mode: 0o755 });
}

/** 받은 내용을 기록하고 이벤트를 출력한다. 실제 Codex처럼 진행 상황을 답보다 먼저 보낸다. */
function installAnswer(text: string): void {
    const events = [
        { type: 'thread.started', thread_id: 't' },
        { type: 'item.completed', item: { type: 'error', message: 'Code Mode is unavailable' } },
        { type: 'item.completed', item: { type: 'agent_message', text: '살펴보겠습니다.' } },
        { type: 'item.completed', item: { type: 'agent_message', text } },
        { type: 'turn.completed', usage: {} },
    ];
    const args = 'process.argv.slice(2)';
    install(`
        const args = ${args};
        const received = {
            args, env: process.env, folder: process.cwd(), files: fs.readdirSync('.'),
            input: fs.readFileSync(0, 'utf8'),
            schema: JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8')),
        };
        fs.writeFileSync(${JSON.stringify(path.join(bin, 'received.json'))}, JSON.stringify(received));
        console.log(${JSON.stringify(events.map((event) => JSON.stringify(event)).join('\n'))});
    `);
}

function received(): Received {
    return JSON.parse(readFileSync(path.join(bin, 'received.json'), 'utf8')) as Received;
}

const serverEnv = () => ({ PATH: bin, HOME: '/home/teacher', PRIVATE_VALUE: 'hidden' });

async function request(timeout?: number) {
    const onError = vi.fn<(error: unknown) => void>();
    const generation = createCodexGeneration({
        model: 'test-model',
        env: serverEnv(),
        ...(timeout !== undefined && { timeout }),
    });
    const authoring = createAuthoring({ components: registry, generation, onError });
    return { result: await authoring.propose({ text: TEXT, lesson }), onError };
}

it('LEARN-AUTHOR-26 Codex의 마지막 답을 수정 명령으로 바꾼다', async () => {
    installAnswer(JSON.stringify({ result: { kind: 'edit', commands: [RAISE_MAX] } }));
    const { result, onError } = await request();
    expect(onError).not.toHaveBeenCalled();
    if (!result.ok || result.value.kind !== 'proposal') throw new Error(JSON.stringify(result));
    expect(result.value.lesson.definition.variables).toEqual([{ ...example.variables[0], max: 5 }]);
});

it('LEARN-AUTHOR-26 수업은 표준 입력으로 보내고 API와 같은 응답 형식을 요구한다', async () => {
    installAnswer(JSON.stringify({ result: { kind: 'question', text: '?' } }));
    await request();
    const { args, input, schema } = received();

    const json = input.slice(input.lastIndexOf('\n{'));
    expect(JSON.parse(json)).toEqual({
        request: TEXT,
        lesson: example,
        components: registry.list().map((definition) => definition.describe()),
        limits: { commands: 20, components: 30, variables: 10 },
    });
    expect(input).toContain('편집기');
    expect(args.join(' ')).not.toContain(TEXT);
    expect(args.join(' ')).not.toContain(example.title);
    expect(schema).toMatchObject({ type: 'object', required: ['result'] });
    expect(args[args.indexOf('--model') + 1]).toBe('test-model');
    expect(args[args.indexOf('--effort') + 1]).toBe('medium');
});

it('LEARN-CREATE-10 Codex에도 새 수업의 지시와 응답 형식을 보낸다', async () => {
    installAnswer(JSON.stringify({ result: { kind: 'question', text: '?' } }));
    const generation = createCodexGeneration({ model: 'test-model', env: serverEnv() });
    const authoring = createAuthoring({ components: registry, generation, onError: vi.fn() });
    const result = await authoring.create({ text: TEXT, lessonId: 'new-1' });
    expect(result).toEqual({ ok: true, value: { kind: 'question', text: '?' } });

    const { input, schema } = received();
    expect(JSON.parse(input.slice(input.lastIndexOf('\n{')))).toMatchObject({ lesson: null });
    expect(input).not.toContain('updateComponent');
    expect(JSON.stringify(schema)).toContain('"create"');
    expect(JSON.stringify(schema)).not.toContain('commands');
});

it('LEARN-AUTHOR-26 권한을 끄고 비어 있는 임시 폴더에서 실행한 뒤 지운다', async () => {
    installAnswer('{}');
    await request();
    const { args, env, folder, files } = received();

    const values = (flag: string) => args.filter((_, index) => args[index - 1] === flag);
    expect(args[0]).toBe('exec');
    expect(values('--sandbox')).toEqual(['read-only']);
    expect(values('--web-search')).toEqual(['disabled']);
    expect(args).toEqual(
        expect.arrayContaining(['--ignore-user-config', '--ignore-rules', '--ephemeral'])
    );
    expect(values('--disable')).toEqual(
        expect.arrayContaining([
            'code_mode_host',
            'shell_tool',
            'unified_exec',
            'view_image',
            'image_generation',
            'apps',
            'plugins',
            'hooks',
        ])
    );
    expect(values('-c')).toEqual(
        expect.arrayContaining([
            'approval_policy="never"',
            'skills.include_instructions=false',
            'project_doc_max_bytes=0',
            'forced_login_method="chatgpt"',
        ])
    );
    expect(args.join(' ')).not.toContain('dangerously');

    // macOS는 실행한 프로그램의 환경 변수에 이 값을 스스로 넣는다.
    const { __CF_USER_TEXT_ENCODING: _encoding, HOME: home, ...rest } = env;
    expect(rest).toEqual({
        PATH: bin,
        CODEX_HOME: '/home/teacher/.codex',
        NODE_ENV: 'production',
    });
    expect(home).not.toBe('/home/teacher');
    expect(files.filter((name) => name !== 'schema.json')).toEqual([]);
    expect(existsSync(folder)).toBe(false);
});

const ACCOUNT = 'account teacher@example.test';
const LIMIT = JSON.stringify({
    type: 'turn.failed',
    error: { message: `You've hit your usage limit. ${ACCOUNT}` },
});
it.each([
    [
        '로그인하지 않음',
        `console.error('Error: Not logged in. ${ACCOUNT}'); process.exit(1);`,
        'codex login',
    ],
    ['사용 한도를 넘음', `console.log(${JSON.stringify(LIMIT)}); process.exit(1);`, '사용 한도'],
    ['입력을 읽지 않고 끝남', `console.error('${ACCOUNT}'); process.exit(2);`, '종료 코드 2'],
    ['답 없이 끝남', 'fs.readFileSync(0);', '읽을 수 없'],
])('LEARN-AUTHOR-27 %s의 원인만 기록한다', async (_name, script, cause) => {
    const record = JSON.stringify(path.join(bin, 'folder.txt'));
    install(`fs.writeFileSync(${record}, process.cwd());\n${script}`);
    const { result, onError } = await request();
    expect(result).toMatchObject({ ok: false, error: { code: 'generationFailed' } });

    expect(onError).toHaveBeenCalledOnce();
    const error = onError.mock.calls[0]![0] as Error;
    expect(error.message).toContain(cause);
    const recorded = `${String(error.stack)} ${String(error.cause)}`;
    for (const hidden of [ACCOUNT, TEXT, example.title]) expect(recorded).not.toContain(hidden);
    expect(existsSync(readFileSync(path.join(bin, 'folder.txt'), 'utf8'))).toBe(false);
});

it('LEARN-AUTHOR-27 Codex를 설치하지 않았으면 알린다', async () => {
    const { result, onError } = await request();
    expect(result).toMatchObject({ ok: false, error: { code: 'generationFailed' } });
    expect((onError.mock.calls[0]![0] as Error).message).toContain('찾을 수 없');
});

it('LEARN-AUTHOR-27 정한 시간 안에 끝나지 않으면 실행을 강제로 끝낸다', async () => {
    const pidFile = path.join(bin, 'pid.txt');
    install(`
        process.on('SIGTERM', () => {});
        fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
        setInterval(() => {}, 1000);
    `);
    const { result, onError } = await request(1000);
    expect(result).toMatchObject({ ok: false, error: { code: 'generationFailed' } });
    expect((onError.mock.calls[0]![0] as Error).message).toContain('시간');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow('ESRCH');
});

it('LEARN-AUTHOR-24 설정에 적은 생성기를 쓴다', async () => {
    installAnswer(JSON.stringify({ result: { kind: 'question', text: 'Codex의 답' } }));
    const context = {
        text: '첫 번째 문제를 삭제해줘',
        lesson: lesson.definition,
        components: [],
        limits: { commands: 20, components: 30, variables: 10 },
    };
    const fetch = vi.fn<typeof globalThis.fetch>();
    const select = (generator: string, more: readonly [string, string][] = []) =>
        selectGeneration(
            {
                ...serverEnv(),
                ...Object.fromEntries([['OPENAI_API_KEY', 'sk-test-000'], ...more]),
                STUDIO_GENERATOR: generator,
            },
            fetch
        );

    const codex = select('codex');
    expect(codex.scripted).toBe(false);
    expect(await codex.generation.generate(context)).toMatchObject({ text: 'Codex의 답' });
    expect(received().args).toContain('gpt-6.3-astra');
    await select('codex', [['OPENAI_MODEL', 'gpt-6.2-sol']]).generation.generate(context);
    expect(received().args).toContain('gpt-6.2-sol');

    const scripted = select(' scripted ');
    expect(scripted.scripted).toBe(true);
    expect(await scripted.generation.generate(context)).toMatchObject({ kind: 'edit' });
    expect(fetch).not.toHaveBeenCalled();
    expect(() => select('claude')).toThrow('codex');
});
