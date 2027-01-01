import type { Generation, GenerationContext, GenerationPort } from '@learning/authoring';
import { z } from 'zod';
import { RefusedError, readJson } from './ask.js';
import type { AskModel } from './ask.js';
import { writeInstructions } from './instructions.js';

/**
 * 모델과 주고받는 응답 형식. 엄격한 구조화 출력에 맞춰 모든 속성을 필수로 적고 바꾸지 않는 값은 `null`로 받는다.
 * 컴포넌트마다 다른 속성과 정답은 JSON 문자열로 받는다. 읽으면서 `Generation`으로 바꾼다.
 */

/** 문서에 적힌 키워드만 쓰도록 `const` 대신 값이 하나인 `enum`을 만든다. */
function only<const T extends string>(value: T): z.ZodType<T, T> {
    return z.enum([value]);
}

function orNull<T extends z.ZodType>(schema: T): z.ZodUnion<[T, z.ZodNull]> {
    return z.union([schema, z.null()]);
}

type WithoutNull<T> = { [K in keyof T]?: Exclude<T[K], null> };

/** 바꾸지 않는다는 뜻의 `null`을 뺀다. */
function omitNull<T extends object>(value: T): WithoutNull<T> {
    const result: WithoutNull<T> = {};
    for (const name in value) {
        const item = value[name];
        if (Object.hasOwn(value, name) && present(item)) result[name] = item;
    }
    return result;
}

function present<T>(item: T): item is Exclude<T, null> {
    return item !== null;
}

const jsonText = z.string().transform((text, context): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        context.addIssue({ code: 'custom', message: 'JSON으로 읽을 수 없습니다.' });
        return z.NEVER;
    }
});
const props = jsonText.pipe(z.record(z.string(), z.json()));
const key = jsonText.pipe(z.json());
const bindings = z
    .array(z.strictObject({ name: z.string(), variableId: z.string() }))
    .transform((items) => Object.fromEntries(items.map((item) => [item.name, item.variableId])));

const id = z.string();
const after = orNull(id);
const component = z.strictObject({ id, type: z.string(), version: z.number(), props, bindings });
const assessment = z.strictObject({
    key,
    hints: z.array(z.string()),
    explanation: z.string(),
});
const range = { initial: z.number(), min: z.number(), max: z.number(), step: z.number() };
const variable = z.strictObject({ id, type: only('number'), ...range });

const command = z.union([
    z.strictObject({
        type: only('updateLesson'),
        changes: z
            .strictObject({ title: orNull(z.string()), objective: orNull(z.string()) })
            .transform((changes) => omitNull(changes)),
    }),
    z.strictObject({ type: only('addVariable'), variable }),
    z.strictObject({
        type: only('updateVariable'),
        variableId: id,
        changes: z
            .strictObject({
                initial: orNull(range.initial),
                min: orNull(range.min),
                max: orNull(range.max),
                step: orNull(range.step),
            })
            .transform((changes) => omitNull(changes)),
    }),
    z.strictObject({ type: only('removeVariable'), variableId: id }),
    z
        .strictObject({
            type: only('addComponent'),
            after,
            component,
            assessment: orNull(assessment),
        })
        .transform(({ assessment: added, ...rest }) => ({
            ...rest,
            ...(added && { assessment: added }),
        })),
    z.strictObject({
        type: only('updateComponent'),
        componentId: id,
        changes: z
            .strictObject({ props: orNull(props), bindings: orNull(bindings) })
            .transform((changes) => omitNull(changes)),
    }),
    z.strictObject({ type: only('moveComponent'), componentId: id, after }),
    z.strictObject({ type: only('removeComponent'), componentId: id }),
    z.strictObject({
        type: only('updateAssessment'),
        componentId: id,
        changes: z
            .strictObject({
                key: orNull(key),
                hints: orNull(z.array(z.string())),
                explanation: orNull(z.string()),
            })
            .transform((changes) => omitNull(changes)),
    }),
]);

const question = z.strictObject({ kind: only('question'), text: z.string() });

/** 부분 수정의 응답. 최상위에는 객체만 쓸 수 있어 `result`에 담는다. */
const editReply = z.strictObject({
    result: z.union([z.strictObject({ kind: only('edit'), commands: z.array(command) }), question]),
}) satisfies z.ZodType<{ result: Generation }>;

/** 새 수업의 응답 */
const createReply = z.strictObject({
    result: z.union([
        z.strictObject({
            kind: only('create'),
            lesson: z.strictObject({
                title: z.string(),
                objective: z.string(),
                variables: z.array(variable),
                components: z.array(component),
                assessment: z.array(assessment.extend({ componentId: id })),
            }),
        }),
        question,
    ]),
}) satisfies z.ZodType<{ result: Generation }>;

/** 응답 형식을 고르는 데 필요한 값 */
type Target = Pick<GenerationContext, 'lesson'>;

function replyTo({ lesson }: Target): z.ZodType<{ result: Generation }> {
    return lesson ? editReply : createReply;
}

/** 모델이 요청을 거절했을 때 교사에게 보여 줄 말 */
const REFUSED: Generation = {
    kind: 'question',
    text: '이 요청은 처리할 수 없습니다. 다른 내용으로 요청해 주세요.',
};

/** 모델에 수정 명령이나 새 수업을 만들게 하는 생성기를 만든다. */
export function generateWith(ask: AskModel): GenerationPort {
    return {
        generate: async (context) => {
            try {
                const text = await ask({
                    name: 'lesson_edit',
                    instructions: writeInstructions(context),
                    input: writeInput(context),
                    schema: replySchema(context),
                });
                return readReply(text, context);
            } catch (error) {
                if (error instanceof RefusedError) return REFUSED;
                throw error;
            }
        },
    };
}

/** 모델에 보내는 요청과 수업. 속성의 뜻은 지시문의 ‘입력’에 있다. */
function writeInput({ text, ...context }: GenerationContext): string {
    return JSON.stringify({ request: text, ...context });
}

/** 모델에 요구하는 응답의 JSON Schema. 부분 수정과 새 수업의 형식이 다르다. */
function replySchema(target: Target): object {
    const { $schema: _dialect, ...schema } = z.toJSONSchema(replyTo(target), { io: 'input' });
    return schema;
}

/**
 * 모델이 적은 글자를 `Generation`으로 바꾼다.
 *
 * @returns 형식이 다르면 받은 값 그대로. 받는 쪽이 다시 검사해 거부한다.
 */
function readReply(text: string, target: Target): unknown {
    const value = readJson(text);
    const parsed = replyTo(target).safeParse(value);
    return parsed.success ? parsed.data.result : value;
}
