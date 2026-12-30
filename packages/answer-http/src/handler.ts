import type { AuthorLesson } from '@learning/contract';
import { gradeAnswer } from '@learning/runtime';
import type { GradingRejection } from '@learning/runtime';
import { z } from 'zod';

const submission = z.strictObject({ componentId: z.string(), answer: z.unknown() });

const STATUS = {
    malformed: 400,
    invalidAnswer: 400,
    unknownQuestion: 404,
} as const satisfies Record<GradingRejection['code'] | 'malformed', number>;

/**
 * 답을 받아 채점하는 HTTP 처리기를 만든다. 정답을 가진 서버에서만 사용한다.
 * 판정은 `{ verdict }`, 거부한 이유는 `{ code }`로 응답한다. 제출 기록은 남기지 않는다.
 *
 * @param lesson 정답이 포함된 제작자용 수업
 */
export function createAnswerHandler(lesson: AuthorLesson): (request: Request) => Promise<Response> {
    return async (request) => {
        const body = submission.safeParse(await readJson(request));
        if (!body.success) return refuse('malformed');

        const graded = gradeAnswer(lesson, body.data.componentId, body.data.answer);
        return graded.ok ? Response.json(graded.value) : refuse(graded.error.code);
    };
}

function refuse(code: keyof typeof STATUS): Response {
    return Response.json({ code }, { status: STATUS[code] });
}

/** @returns 본문의 JSON. 읽을 수 없으면 undefined */
async function readJson(request: Request): Promise<unknown> {
    try {
        return await request.json();
    } catch {
        return undefined;
    }
}
