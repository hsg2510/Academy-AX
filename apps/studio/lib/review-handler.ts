import { createCopyReview } from '@learning/authoring';
import type { CopyReviewOptions } from '@learning/authoring';
import { validateLesson } from '@learning/contract';
import type { ComponentRegistry } from '@learning/contract';
import { z } from 'zod';
import { readJsonBody } from './json-request';
import type { ReviewReply } from './review-reply';

const reviewRequest = z.strictObject({ lesson: z.unknown() });

export interface ReviewHandlerOptions extends CopyReviewOptions {
    /** 수업에서 사용할 수 있는 컴포넌트 */
    readonly components: ComponentRegistry;
}

/**
 * 수업을 받아 문구 작성 규칙에 어긋난 문장으로 응답하는 HTTP 처리기를 만든다.
 * 본문의 형식이나 수업이 잘못되면 400으로 응답하고, 검토하지 못하면 `failed`로 응답한다.
 */
export function createReviewHandler({
    components,
    ...options
}: ReviewHandlerOptions): (request: Request) => Promise<Response> {
    const copy = createCopyReview(options);
    return async (request) => {
        const body = reviewRequest.safeParse(await readJsonBody(request));
        if (!body.success) return new Response(null, { status: 400 });
        const lesson = validateLesson(components, body.data.lesson);
        if (!lesson.ok) return new Response(null, { status: 400 });
        const result = await copy.review(lesson.value);
        const reply: ReviewReply = result.ok
            ? { kind: 'reviewed', findings: result.value }
            : { kind: 'failed' };
        return Response.json(reply);
    };
}
