import { COPY_RULES } from '@learning/authoring';
import type { CopyFinding } from '@learning/authoring';
import { z } from 'zod';

const finding = z.object({
    componentId: z.string(),
    path: z.array(z.union([z.string(), z.number()])).readonly(),
    text: z.string(),
    rule: z.enum(COPY_RULES),
    reason: z.string(),
    suggestion: z.string().exactOptional(),
}) satisfies z.ZodType<CopyFinding>;

/** 서버가 문구 검토 요청에 응답하는 형식. 실패한 원인은 서버에만 기록한다. */
export const reviewReply = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('reviewed'), findings: z.array(finding).readonly() }),
    z.object({ kind: z.literal('failed') }),
]);

export type ReviewReply = z.infer<typeof reviewReply>;
