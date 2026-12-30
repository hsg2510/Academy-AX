import type { AuthorLesson } from '@learning/contract';
import { reviewReply } from './review-reply';
import type { ReviewReply } from './review-reply';

/** 응답을 기다리는 최대 시간(밀리초) */
const TIMEOUT = 60_000;

/** 수업의 문구 검토를 서버에 요청한다. 연결 실패와 시간 초과도 `failed`로 반환하며 예외를 던지지 않는다. */
export async function requestReview({ definition }: AuthorLesson): Promise<ReviewReply> {
    try {
        const response = await fetch('/api/reviews', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ lesson: definition }),
            signal: AbortSignal.timeout(TIMEOUT),
        });
        return response.ok ? reviewReply.parse(await response.json()) : { kind: 'failed' };
    } catch {
        return { kind: 'failed' };
    }
}
