import { createAuthoring } from '@learning/authoring';
import type { Authoring, AuthoringOptions } from '@learning/authoring';
import { validateLesson } from '@learning/contract';
import type { ComponentRegistry } from '@learning/contract';
import { z } from 'zod';
import { readJsonBody } from './json-request';
import type { ProposalReply } from './proposal-reply';

const proposalRequest = z.strictObject({ text: z.string(), lesson: z.unknown() });

/**
 * 요청 문장과 현재 수업을 받아 제안으로 응답하는 HTTP 처리기를 만든다.
 * 수업이 null이면 새 수업을 만든다. 수업은 브라우저에서 오므로 다시 검증한다. 본문의 형식이 잘못되면 400으로 응답하고,
 * 제안을 거부한 이유는 `ProposalReply`로 응답한다.
 */
export function createProposalHandler(
    options: AuthoringOptions
): (request: Request) => Promise<Response> {
    const authoring = createAuthoring(options);
    return async (request) => {
        const body = proposalRequest.safeParse(await readJsonBody(request));
        if (!body.success) return new Response(null, { status: 400 });
        const result = await handle(authoring, options.components, body.data);
        if (!result) return new Response(null, { status: 400 });
        if (!result.ok) return reply({ kind: 'rejected', ...result.error });
        const { value } = result;
        return reply(
            value.kind === 'proposal'
                ? { kind: 'proposal', lesson: value.lesson.definition }
                : { kind: 'question', text: value.text }
        );
    };
}

/** @returns 요청을 처리한 결과. 받은 수업이 검증을 통과하지 못하면 undefined */
async function handle(
    authoring: Authoring,
    components: ComponentRegistry,
    { text, lesson }: z.infer<typeof proposalRequest>
): Promise<Awaited<ReturnType<Authoring['propose']>> | undefined> {
    // 저장소가 없어 겹치는 ID를 찾을 수 없으므로 무작위로 짓는다.
    if (lesson === null) {
        return authoring.create({ text, lessonId: `lesson-${crypto.randomUUID()}` });
    }
    const opened = validateLesson(components, lesson);
    return opened.ok ? authoring.propose({ text, lesson: opened.value }) : undefined;
}

function reply(body: ProposalReply): Response {
    return Response.json(body);
}
