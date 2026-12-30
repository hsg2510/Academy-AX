import type { EditRejectionCode } from '@learning/authoring';
import { z } from 'zod';

const rejectionCodes = [
    'invalidRequest',
    'generationFailed',
    'malformedResponse',
    'commandFailed',
    'limitExceeded',
    'invalidLesson',
    'noChange',
] as const satisfies readonly EditRejectionCode[];

/** 서버가 제안 요청에 응답하는 형식. 수업은 받는 쪽에서 `validateLesson`으로 검증한다. */
export const proposalReply = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('proposal'), lesson: z.unknown() }),
    z.object({ kind: z.literal('question'), text: z.string() }),
    z.object({
        kind: z.literal('rejected'),
        code: z.enum(rejectionCodes),
        issues: z
            .array(
                z.object({
                    path: z.array(z.union([z.string(), z.number()])).readonly(),
                    message: z.string(),
                })
            )
            .readonly(),
    }),
]);

export type ProposalReply = z.infer<typeof proposalReply>;
