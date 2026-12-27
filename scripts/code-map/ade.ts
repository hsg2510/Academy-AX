import { readFileSync } from 'node:fs';
import { providerSchema } from '../../.ade/tools/source/packages/contracts/dist/index.js';
import { DEFAULT_PROVIDER } from '../../.ade/tools/source/packages/bootstrap/dist/providers.js';
import { ClaudeCli } from '../../.ade/tools/source/packages/adapters/claude-cli/dist/process.js';
import { CodexCli } from '../../.ade/tools/source/packages/adapters/codex-cli/dist/process.js';
import { MAX_BYTES } from '../../.ade/tools/source/packages/adapters/model-cli/dist/question.js';

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function record(value: unknown): Record<string, unknown> {
    if (!isRecord(value)) throw new Error('Invalid map object');
    return value;
}

async function ask(message: unknown) {
    const { input, schema } = record(message);
    if (typeof input !== 'string' || !input || Buffer.byteLength(input) > MAX_BYTES) {
        throw new Error('Invalid map prompt');
    }
    const provider = providerSchema.parse(process.env['ADE_AI_PROVIDER'] ?? DEFAULT_PROVIDER);
    const cli = provider === 'claude' ? new ClaudeCli(process.cwd()) : new CodexCli();
    return cli.ask({ input, schema: record(schema), effort: 'low', timeoutMs: 180_000 }, record);
}

try {
    const result = await ask(JSON.parse(readFileSync(0, 'utf8')));
    process.stdout.write(JSON.stringify(result));
} catch {
    process.stderr.write('ADE 지도 요청 실패. 공급자 선택, 인증과 응답 형식을 확인하세요.\n');
    process.exitCode = 1;
}
