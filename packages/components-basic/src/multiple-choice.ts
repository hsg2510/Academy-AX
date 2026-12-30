import { defineComponent } from '@learning/contract';
import { z } from 'zod';

/** 화면도 같은 스키마를 사용한다. 패키지 밖으로는 공개하지 않는다. */
export const multipleChoiceProps = z.strictObject({
    question: z.string().min(1),
    options: z
        .array(z.strictObject({ id: z.string().min(1), text: z.string().min(1) }))
        .min(2)
        .max(10)
        .refine((options) => new Set(options.map(({ id }) => id)).size === options.length, {
            error: '선택지 ID가 중복됩니다.',
        }),
});

/** 실제 선택지의 ID만 통과시킨다. 답과 정답이 같은 규칙을 사용한다. */
function optionId({ options }: z.infer<typeof multipleChoiceProps>): z.ZodType<string> {
    return z.enum(options.map(({ id }) => id));
}

export const multipleChoice = defineComponent({
    type: 'basic.multipleChoice',
    version: 1,
    description: '선택지 중 하나를 고르는 문제',
    props: multipleChoiceProps,
    bindings: [],
    screen: ({ question, options }) => ({
        texts: [
            { path: ['question'], text: question, role: 'question' },
            ...options.map(
                ({ text }, index) =>
                    ({ path: ['options', index, 'text'], text, role: 'option' }) as const
            ),
        ],
    }),
    question: {
        answer: (current) => z.strictObject({ optionId: optionId(current) }),
        key: (current) => z.strictObject({ correctOptionId: optionId(current) }),
        grade: (_props, answer, key) => ({
            verdict: answer.optionId === key.correctOptionId ? 'correct' : 'incorrect',
        }),
        example: {
            props: {
                question: '한 변이 2인 정사각형의 넓이는?',
                options: [
                    { id: 'two', text: '2' },
                    { id: 'four', text: '4' },
                ],
            },
            key: { correctOptionId: 'four' },
        },
    },
});
