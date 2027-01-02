import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** 프로젝트에 고정한 ADE를 바로 쓸 수 없다. 메시지는 해결 방법이며 그대로 출력한다. */
class AdeNotReady extends Error {}

const NOT_INSTALLED =
    '고정한 ADE 설치본을 확인하지 못했습니다. 저장소 루트에서 node .ade/ade.mjs --version을 실행하세요.';
const NO_SDK = '고정한 ADE에 공개 SDK가 없습니다. askStructured를 제공하는 버전을 고정하세요.';

/** 한 번에 외부로 보내는 프롬프트의 최대 크기. */
const MAX_BYTES = 64 * 1024;

interface Pin {
    readonly version: string;
    readonly sha256: string;
}

interface Launcher {
    readonly adeHome: () => string;
    readonly readPin: (config: Record<string, unknown>) => Pin;
    readonly runtimeFolder: (home: string, version: string) => string;
    readonly runtimeStanding: (folder: string, pin: Pin, lock: string) => unknown;
}

interface StructuredRequest {
    readonly input: string;
    readonly schema: Record<string, unknown>;
    readonly effort: 'low';
    readonly timeoutMs: number;
    /** 생략하면 ADE의 기본값인 Claude를 쓴다. 이름이 올바른지는 ADE가 판단한다. */
    readonly provider?: string;
}

interface Sdk {
    readonly askStructured?: (request: StructuredRequest) => Promise<unknown>;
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

/** export가 없는 배포본은 받아들이고, 있는데 함수가 아니면 거부한다. */
function isSdk(value: unknown): value is Sdk {
    return isRecord(value) && (!('askStructured' in value) || hasFunctions(value, 'askStructured'));
}

/** 고정한 버전에 따라 형태가 달라질 수 있으므로 불러올 때마다 확인한다. */
async function load<T>(file: string, matches: (value: unknown) => value is T): Promise<T> {
    const module: unknown = await import(pathToFileURL(file).href);
    if (!matches(module)) throw new Error('Unexpected ADE module');
    return module;
}

/** 공식 실행기와 같은 기준으로 대조한다. 지도 요청 중에는 설치하거나 복구하지 않는다. */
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
        throw new AdeNotReady(NOT_INSTALLED, { cause: error });
    }
    throw new AdeNotReady(NOT_INSTALLED);
}

function requestOf(message: unknown): StructuredRequest {
    const { input, schema } = record(message);
    if (typeof input !== 'string' || !input || Buffer.byteLength(input) > MAX_BYTES) {
        throw new Error('Invalid map prompt');
    }
    const provider = process.env['ADE_AI_PROVIDER'];
    return {
        input,
        schema: record(schema),
        effort: 'low',
        timeoutMs: 180_000,
        ...(provider === undefined ? {} : { provider }),
    };
}

async function ask(message: unknown): Promise<Record<string, unknown>> {
    const request = requestOf(message);
    const folder = await installedAde();
    const { askStructured } = await load(path.join(folder, 'index.js'), isSdk);
    if (askStructured === undefined) throw new AdeNotReady(NO_SDK);
    return record(await askStructured(request));
}

try {
    const result = await ask(JSON.parse(readFileSync(0, 'utf8')));
    process.stdout.write(JSON.stringify(result));
} catch (error) {
    // 다른 오류의 원문에는 모델의 답이 섞일 수 있다.
    const reason =
        error instanceof AdeNotReady
            ? error.message
            : 'ADE 지도 요청 실패. 공급자 선택, 인증과 응답 형식을 확인하세요.';
    process.stderr.write(reason + '\n');
    process.exitCode = 1;
}
