import type { Grade, JsonValue, Result } from '@learning/contract';
import { z } from 'zod';

const grade = z.object({ verdict: z.enum(['correct', 'incorrect']) });

/** 응답을 기다리는 최대 시간(밀리초) */
const TIMEOUT = 10_000;

/** 판정을 받지 못한 이유. `rejected`는 서버가 답을 거부한 것이고 `unavailable`은 다시 시도할 수 있다. */
export interface AnswerFailure {
    readonly code: 'rejected' | 'unavailable';
}

/**
 * `createAnswerHandler`가 처리하는 주소로 답을 보내는 함수를 만든다.
 * 보낸 답에 대한 실패는 모두 결과로 반환하며 예외를 던지지 않는다.
 *
 * @param url 채점 주소
 * @param send 요청을 보내는 방법. 생략하면 `fetch`를 사용한다.
 */
export function createAnswerClient(
    url: string,
    send: typeof fetch = (input, init) => fetch(input, init)
): (componentId: string, answer: JsonValue) => Promise<Result<Grade, AnswerFailure>> {
    return async (componentId, answer) => {
        try {
            const response = await send(url, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ componentId, answer }),
                signal: AbortSignal.timeout(TIMEOUT),
            });
            if (response.ok) return { ok: true, value: grade.parse(await response.json()) };
            const refused = response.status === 400 || response.status === 404;
            return { ok: false, error: { code: refused ? 'rejected' : 'unavailable' } };
        } catch {
            // 연결 실패, 시간 초과, 읽을 수 없는 응답은 모두 다시 제출할 수 있는 실패다.
            return { ok: false, error: { code: 'unavailable' } };
        }
    };
}
