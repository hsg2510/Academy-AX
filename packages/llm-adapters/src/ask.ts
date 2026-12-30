/** 모델의 추론 강도. 모든 연결이 같은 값을 쓴다. */
export const REASONING_EFFORT = 'medium';

/** 응답을 기다리는 최대 시간(밀리초). 브라우저가 기다리는 60초보다 먼저 끝나야 교사가 실패한 이유를 볼 수 있다. */
export const RESPONSE_TIMEOUT = 50_000;

/** 모델에 맡길 일 하나 */
export interface Prompt {
    /** 응답 형식의 이름. 영문과 밑줄만 쓴다. */
    readonly name: string;
    readonly instructions: string;
    /** 지시와 구분해 보내는 JSON 글자 */
    readonly input: string;
    /** 응답의 JSON Schema */
    readonly schema: object;
}

/**
 * 모델에 한 번 묻는다. OpenAI와 Codex가 구현한다.
 *
 * @returns 모델이 적은 글자. 형식은 받는 쪽이 검사한다.
 * @throws RefusedError 모델이 거절했을 때
 * @throws Error 연결하지 못했거나 응답을 읽을 수 없을 때
 */
export type AskModel = (prompt: Prompt) => Promise<string>;

/** 모델이 답하기를 거절했다. 거절한 이유는 영어일 수 있어 담지 않는다. */
export class RefusedError extends Error {
    constructor() {
        super('모델이 요청을 거절했습니다.');
    }
}

/** 모델이 적은 JSON을 읽는다. JSON이 아니면 받은 글자를 그대로 반환한다. */
export function readJson(text: string): unknown {
    try {
        return JSON.parse(text);
    } catch {
        return text;
    }
}
