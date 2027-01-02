import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 프로젝트에 고정한 ADE를 바로 쓸 수 없다. 지도 요청 중에는 설치하거나 복구하지 않는다. */
class AdeNotReady extends Error {}

interface Launcher {
    readonly adeHome: () => string;
    readonly readPin: (config: Record<string, unknown>) => { readonly version: string };
    readonly runtimeFolder: (home: string, version: string) => string;
    readonly runtimeStanding: (folder: string, pin: unknown, lock: string) => unknown;
}

interface Question {
    readonly input: string;
    readonly schema: Record<string, unknown>;
    readonly effort: 'low';
    readonly timeoutMs: number;
}

interface Client {
    readonly ask: <T>(question: Question, convert: (answer: unknown) => T) => Promise<T>;
}

interface Contracts {
    readonly providerSchema: { readonly parse: (value: unknown) => 'claude' | 'codex' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
    if (!isRecord(value)) throw new Error('Invalid map object');
    return value;
}

function hasFunctions(value: unknown, ...names: string[]): boolean {
    return isRecord(value) && names.every((name) => typeof value[name] === 'function');
}

function isLauncher(value: unknown): value is Launcher {
    return hasFunctions(value, 'adeHome', 'readPin', 'runtimeFolder', 'runtimeStanding');
}

function isContracts(value: unknown): value is Contracts {
    return isRecord(value) && hasFunctions(value['providerSchema'], 'parse');
}

function isDefaults(value: unknown): value is { readonly DEFAULT_PROVIDER: string } {
    return isRecord(value) && typeof value['DEFAULT_PROVIDER'] === 'string';
}

function isLimits(value: unknown): value is { readonly MAX_BYTES: number } {
    return isRecord(value) && typeof value['MAX_BYTES'] === 'number';
}

function isClaude(value: unknown): value is { readonly ClaudeCli: new (folder: string) => Client } {
    return hasFunctions(value, 'ClaudeCli');
}

function isCodex(value: unknown): value is { readonly CodexCli: new () => Client } {
    return hasFunctions(value, 'CodexCli');
}

/** 배포본은 내부 모듈의 호환성을 약속하지 않으므로 불러올 때마다 형태를 확인한다. */
async function load<T>(file: string, matches: (value: unknown) => value is T): Promise<T> {
    const module: unknown = await import(pathToFileURL(file).href);
    if (!matches(module)) throw new Error('Unexpected ADE module');
    return module;
}

/** 공식 실행기와 같은 기준으로 버전, 배포 파일, 의존성과 설치된 파일의 해시를 대조한다. */
async function installedAde(): Promise<string> {
    const settings = fileURLToPath(new URL('../../.ade/', import.meta.url));
    try {
        const launcher = await load(path.join(settings, 'ade.mjs'), isLauncher);
        const config: unknown = JSON.parse(
            readFileSync(path.join(settings, 'config.json'), 'utf8')
        );
        const pin = launcher.readPin(record(config));
        const lock = readFileSync(path.join(settings, 'ade.lock.json'), 'utf8');
        const folder = launcher.runtimeFolder(launcher.adeHome(), pin.version);
        if (launcher.runtimeStanding(folder, pin, lock) === 'ready') return folder;
    } catch (error) {
        throw new AdeNotReady('ADE settings', { cause: error });
    }
    throw new AdeNotReady('ADE runtime');
}

async function clientOf(ade: string): Promise<Client> {
    const { providerSchema } = await load(path.join(ade, 'contracts/index.js'), isContracts);
    const { DEFAULT_PROVIDER } = await load(path.join(ade, 'bootstrap/providers.js'), isDefaults);
    const provider = providerSchema.parse(process.env['ADE_AI_PROVIDER'] ?? DEFAULT_PROVIDER);
    if (provider === 'claude') {
        const { ClaudeCli } = await load(path.join(ade, 'claude-cli/process.js'), isClaude);
        return new ClaudeCli(process.cwd());
    }
    const { CodexCli } = await load(path.join(ade, 'codex-cli/process.js'), isCodex);
    return new CodexCli();
}

async function ask(message: unknown): Promise<Record<string, unknown>> {
    const { input, schema } = record(message);
    const ade = await installedAde();
    const { MAX_BYTES } = await load(path.join(ade, 'model-cli/question.js'), isLimits);
    if (typeof input !== 'string' || !input || Buffer.byteLength(input) > MAX_BYTES) {
        throw new Error('Invalid map prompt');
    }
    const question: Question = { input, schema: record(schema), effort: 'low', timeoutMs: 180_000 };
    const client = await clientOf(ade);
    return client.ask(question, record);
}

try {
    const result = await ask(JSON.parse(readFileSync(0, 'utf8')));
    process.stdout.write(JSON.stringify(result));
} catch (error) {
    process.stderr.write(
        error instanceof AdeNotReady
            ? '고정한 ADE 설치본을 확인하지 못했습니다. 저장소 루트에서 node .ade/ade.mjs --version을 실행하세요.\n'
            : 'ADE 지도 요청 실패. 공급자 선택, 인증과 응답 형식을 확인하세요.\n'
    );
    process.exitCode = 1;
}
