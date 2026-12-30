import type { GenerationContext, GenerationPort } from '@learning/authoring';
import { z } from 'zod';
import { writeInstructions } from './instructions.js';
import { REASONING_EFFORT, RESPONSE_TIMEOUT, readReply, replySchema, writeInput } from './wire.js';

const ENDPOINT = 'https://api.openai.com/v1/responses';
/** 추론까지 포함한 출력 토큰의 한도. 응답 하나의 비용이 끝없이 늘지 않게 한다. */
const MAX_OUTPUT_TOKENS = 16_000;

/** 모델이 요청을 거절했을 때 교사에게 보여 줄 말. 거절한 이유는 영어일 수 있어 전하지 않는다. */
const REFUSED = '이 요청은 처리할 수 없습니다. 다른 내용으로 요청해 주세요.';

export interface OpenAiOptions {
    /** OpenAI API 키. 서버에서만 사용한다. */
    readonly key: string;
    /** 모델 이름. 예: `gpt-6.3-astra` */
    readonly model: string;
    /** 요청을 보내는 함수. 생략하면 전역 `fetch`를 쓴다. */
    readonly fetch?: typeof globalThis.fetch;
    /** 응답을 기다리는 최대 시간(밀리초). 생략하면 50초 */
    readonly timeout?: number;
}

/**
 * OpenAI Responses API로 수정 명령이나 새 수업을 만드는 생성기.
 *
 * @throws Error 키에 HTTP 헤더로 보낼 수 없는 글자가 있을 때
 */
export function createOpenAiGeneration(options: OpenAiOptions): GenerationPort {
    const { key, model, fetch = globalThis.fetch, timeout = RESPONSE_TIMEOUT } = options;
    // 이대로 보내면 fetch가 키 전체를 오류 메시지에 넣는다.
    if (!/^[\u0021-\u007E]+$/u.test(key)) {
        throw new Error('OpenAI 키에 공백이나 사용할 수 없는 글자가 있습니다.');
    }
    return {
        generate: async (context) => {
            const response = await fetch(ENDPOINT, {
                method: 'POST',
                headers: {
                    authorization: `Bearer ${key}`,
                    'content-type': 'application/json',
                },
                body: JSON.stringify(requestBody(model, context)),
                signal: AbortSignal.timeout(timeout),
            });
            if (!response.ok) throw await describeFailure(response);
            return readOutput(await response.json(), context);
        },
    };
}

function requestBody(model: string, context: GenerationContext): object {
    return {
        model,
        // 생략하면 OpenAI가 응답을 30일 이상 보관한다.
        store: false,
        reasoning: { effort: REASONING_EFFORT },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        instructions: writeInstructions(context),
        input: writeInput(context),
        text: {
            format: {
                type: 'json_schema',
                name: 'lesson_edit',
                strict: true,
                schema: replySchema(context),
            },
        },
    };
}

const failureBody = z.object({ error: z.object({ code: z.string() }) });

/** 설명에는 키의 일부가 들어 있을 수 있어 오류 코드와 요청 ID만 남긴다. */
async function describeFailure(response: Response): Promise<Error> {
    // 중간 서버가 보낸 HTML처럼 JSON이 아니면 상태만 남긴다.
    const parsed = failureBody.safeParse(await response.json().catch(() => null));
    const details = [
        `HTTP ${String(response.status)}`,
        parsed.success ? parsed.data.error.code : undefined,
        response.headers.get('x-request-id') ?? undefined,
    ];
    const known = details.filter((detail) => detail !== undefined);
    return new Error(`OpenAI가 요청을 처리하지 못했습니다. ${known.join(', ')}`);
}

const responseBody = z.object({
    status: z.string(),
    incomplete_details: z.object({ reason: z.string() }).nullish(),
    output: z.array(z.object({ type: z.string(), content: z.unknown().optional() })),
});
const messageContent = z.array(
    z.union([
        z.object({ type: z.literal('output_text'), text: z.string() }),
        z.object({ type: z.literal('refusal'), refusal: z.string() }),
    ])
);

function readOutput(body: unknown, context: GenerationContext): unknown {
    const parsed = responseBody.safeParse(body);
    if (!parsed.success) throw unreadable();
    const { status, incomplete_details: incomplete, output } = parsed.data;
    if (status !== 'completed') {
        const reason = incomplete?.reason ?? status;
        throw new Error(`OpenAI의 응답이 끝나지 않았습니다. ${reason}`);
    }

    const message = messageContent.safeParse(
        output.find(({ type }) => type === 'message')?.content
    );
    if (!message.success) throw unreadable();
    if (message.data.some(({ type }) => type === 'refusal')) {
        return { kind: 'question', text: REFUSED };
    }
    const text = message.data.map((part) => ('text' in part ? part.text : '')).join('');
    return readReply(text, context);
}

function unreadable(): Error {
    return new Error('OpenAI의 응답을 읽을 수 없습니다.');
}
