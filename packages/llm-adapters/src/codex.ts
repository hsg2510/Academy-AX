import type { GenerationPort, ReviewPort } from '@learning/authoring';
import { execFile } from 'node:child_process';
import type { ExecFileException } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { REASONING_EFFORT, RESPONSE_TIMEOUT } from './ask.js';
import type { AskModel } from './ask.js';
import { reviewWith } from './review.js';
import { generateWith } from './wire.js';

/** 진행 이벤트까지 담은 출력의 한도(바이트) */
const MAX_OUTPUT = 10 * 1024 * 1024;
const SCHEMA_FILE = 'schema.json';

/**
 * Codex가 쓰지 못하게 하는 기능. 수업을 고치거나 검토하는 데는 글을 쓰는 것 말고 필요한 권한이 없다.
 * `code_mode_host`를 끄면 나머지 도구를 실행하는 곳이 없어져 여기에 빠진 도구도 실패한다.
 */
const DISABLED_FEATURES = [
    'code_mode_host',
    'shell_tool',
    'unified_exec',
    'view_image',
    'image_generation',
    'browser_use',
    'computer_use',
    'apps',
    'plugins',
    'hooks',
    'multi_agent',
    'memories',
    'goals',
    'sleep_tool',
];

const SETTINGS = [
    'approval_policy="never"',
    // API 키가 있어도 쓰지 않는다. 키로 부를 때는 `createOpenAiGeneration`을 쓴다.
    'model_provider="openai"',
    'forced_login_method="chatgpt"',
    // 개인 스킬, AGENTS.md, 컴퓨터의 환경을 모델에 보내지 않는다.
    'skills.include_instructions=false',
    'project_doc_max_bytes=0',
    'include_environment_context=false',
];

export interface CodexOptions {
    /** 모델 이름. ChatGPT 요금제에서 쓸 수 있어야 한다. */
    readonly model: string;
    /** 서버의 환경 변수. `PATH`에서 `codex`를 찾고 `HOME`과 `CODEX_HOME`으로 저장된 로그인을 찾는다. */
    readonly env: Readonly<Record<string, string | undefined>>;
    /** 응답을 기다리는 최대 시간(밀리초). 생략하면 50초 */
    readonly timeout?: number;
}

/** ChatGPT로 로그인한 Codex CLI로 수정 명령이나 새 수업을 만드는 생성기. 이 컴퓨터에서 개발할 때만 쓴다. */
export function createCodexGeneration(options: CodexOptions): GenerationPort {
    return generateWith(askCodex(options));
}

/** ChatGPT로 로그인한 Codex CLI로 문구를 검토하는 검토기. 이 컴퓨터에서 개발할 때만 쓴다. */
export function createCodexReview(options: CodexOptions): ReviewPort {
    return reviewWith(askCodex(options));
}

function askCodex(options: CodexOptions): AskModel {
    return async ({ instructions, input, schema }) => {
        const folder = await mkdtemp(path.join(tmpdir(), 'lesson-codex-'));
        try {
            await writeFile(path.join(folder, SCHEMA_FILE), JSON.stringify(schema));
            const prompt = `${instructions}\n\n# 이번 입력\n${input}`;
            return findAnswer(await run(options, folder, prompt));
        } finally {
            await rm(folder, { recursive: true, force: true });
        }
    };
}

/** @returns Codex가 한 줄에 하나씩 출력한 JSON 이벤트 */
function run(options: CodexOptions, folder: string, prompt: string): Promise<string> {
    const { model, env, timeout = RESPONSE_TIMEOUT } = options;
    return new Promise((resolve, reject) => {
        const child = execFile(
            'codex',
            buildArguments(model, folder),
            {
                cwd: folder,
                env: {
                    // Next.js 앱에서는 환경 변수의 타입이 이 값을 요구한다.
                    NODE_ENV: 'production',
                    PATH: env['PATH'],
                    // 개인 스킬을 찾지 못하게 하고 저장된 로그인의 위치만 따로 알려 준다.
                    HOME: folder,
                    CODEX_HOME: env['CODEX_HOME'] ?? path.join(env['HOME'] ?? homedir(), '.codex'),
                },
                timeout,
                killSignal: 'SIGKILL',
                maxBuffer: MAX_OUTPUT,
            },
            (error, stdout, stderr) => {
                if (error) reject(describeFailure(error, stdout + stderr));
                else resolve(stdout);
            }
        );
        // 입력을 다 읽지 않고 끝나면 쓰기 오류가 난다. 원인은 위에서 종료 코드로 알린다.
        child.stdin?.on('error', ignore);
        child.stdin?.end(prompt);
    });
}

function buildArguments(model: string, folder: string): string[] {
    return [
        'exec',
        '--json',
        '--ignore-user-config',
        '--ignore-rules',
        '--ephemeral',
        '--skip-git-repo-check',
        '--no-subagents',
        '--sandbox',
        'read-only',
        '--web-search',
        'disabled',
        '--model',
        model,
        '--effort',
        REASONING_EFFORT,
        '--output-schema',
        path.join(folder, SCHEMA_FILE),
        ...DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
        ...SETTINGS.flatMap((setting) => ['-c', setting]),
        // 수업은 실행 인자 대신 표준 입력으로 받는다.
        '-',
    ];
}

function ignore(): void {
    // 처리할 일이 없다. 듣는 곳이 없으면 이 오류로 서버가 멈춘다.
}

/** Codex의 설명에는 계정 정보가 들어 있을 수 있어 원인만 구분한다. */
function describeFailure({ code, killed }: ExecFileException, output: string): Error {
    if (code === 'ENOENT') return new Error('Codex CLI를 찾을 수 없습니다.');
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return unreadable();
    if (killed === true) return new Error('Codex가 정한 시간 안에 답하지 않았습니다.');
    if (/not logged in/iu.test(output)) {
        return new Error('Codex에 로그인되어 있지 않습니다. codex login을 실행해 주세요.');
    }
    if (/usage limit/iu.test(output)) {
        return new Error('Codex를 쓰는 ChatGPT 요금제의 사용 한도를 넘었습니다.');
    }
    return new Error(`Codex가 요청을 처리하지 못했습니다. 종료 코드 ${String(code)}`);
}

const answerEvent = z.object({
    type: z.literal('item.completed'),
    item: z.object({ type: z.literal('agent_message'), text: z.string() }),
});

/** 진행 상황을 알리는 말도 같은 형식으로 오므로 마지막 말을 답으로 본다. */
function findAnswer(output: string): string {
    const answers = output.split('\n').flatMap((line) => {
        const event = answerEvent.safeParse(parseEvent(line));
        return event.success ? [event.data.item.text] : [];
    });
    const answer = answers.at(-1);
    if (answer === undefined) throw unreadable();
    return answer;
}

function parseEvent(line: string): unknown {
    try {
        return JSON.parse(line);
    } catch {
        return undefined;
    }
}

function unreadable(): Error {
    return new Error('Codex의 응답을 읽을 수 없습니다.');
}
