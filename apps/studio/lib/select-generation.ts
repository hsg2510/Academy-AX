import type { GenerationPort, ReviewPort } from '@learning/authoring';
import {
    createCodexGeneration,
    createCodexReview,
    createOpenAiGeneration,
    createOpenAiReview,
} from '@learning/llm-adapters';
import { scriptedGeneration } from './scripted-generation';
import { scriptedReview } from './scripted-review';

const DEFAULT_MODEL = 'gpt-6.3-astra';

export interface SelectedGeneration {
    readonly generation: GenerationPort;
    /** 생성기와 같은 모델로 문구를 검토한다. */
    readonly reviewer: ReviewPort;
    /** 정해 둔 요청과 문장만 다루는지 여부 */
    readonly scripted: boolean;
}

const SCRIPTED: SelectedGeneration = {
    generation: scriptedGeneration,
    reviewer: scriptedReview,
    scripted: true,
};

type Environment = Readonly<Record<string, string | undefined>>;

/**
 * 서버의 환경 변수에 따라 생성기와 검토기를 고른다.
 * `STUDIO_GENERATOR`를 적지 않으면 키가 있을 때 OpenAI API를, 없을 때 고정 응답을 쓴다.
 *
 * @param env `STUDIO_GENERATOR`, `OPENAI_API_KEY`, `OPENAI_MODEL`을 읽을 환경 변수
 * @param fetch OpenAI에 요청을 보내는 함수. 테스트에서 바꾼다.
 * @throws Error 설정이나 키의 형식이 잘못됐을 때
 */
export function selectGeneration(
    env: Environment,
    fetch?: typeof globalThis.fetch
): SelectedGeneration {
    const model = read(env, 'OPENAI_MODEL') ?? DEFAULT_MODEL;
    const generator = read(env, 'STUDIO_GENERATOR');
    switch (generator) {
        case 'scripted': {
            return SCRIPTED;
        }
        case 'codex': {
            const options = { model, env };
            return connect(createCodexGeneration(options), createCodexReview(options));
        }
        case undefined: {
            const key = read(env, 'OPENAI_API_KEY');
            if (key === undefined) return SCRIPTED;
            const options = { key, model, ...(fetch && { fetch }) };
            return connect(createOpenAiGeneration(options), createOpenAiReview(options));
        }
        default: {
            throw new Error('STUDIO_GENERATOR에는 codex나 scripted를 적어 주세요.');
        }
    }
}

function connect(generation: GenerationPort, reviewer: ReviewPort): SelectedGeneration {
    return { generation, reviewer, scripted: false };
}

/** @returns 앞뒤 공백을 뺀 값. 없거나 비어 있으면 undefined */
function read(env: Environment, name: string): string | undefined {
    const value = env[name]?.trim();
    return value === '' ? undefined : value;
}
