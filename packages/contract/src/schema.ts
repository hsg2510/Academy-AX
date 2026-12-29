import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-zA-Z0-9-]{0,63}$/u, {
    error: 'ID는 영문 소문자로 시작하는 영문자, 숫자, 하이픈 1자–64자여야 합니다.',
});
const sentence = z.string().min(1);

const variable = z.strictObject({
    id,
    type: z.literal('number'),
    initial: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
});

const component = z.strictObject({
    id,
    type: sentence,
    version: z.int().positive(),
    props: z.record(z.string(), z.json()),
    bindings: z.record(z.string(), z.string()),
});

const assessmentItem = z.strictObject({
    componentId: z.string(),
    key: z.json(),
    hints: z.array(sentence),
    explanation: sentence,
});

export const SCHEMA_VERSION = 2;

/** 학생에게 공개하는 수업의 구조. 정의에 없는 속성을 거부해 평가 정보의 유입을 막는다. */
export const learnerLessonSchema = z.strictObject({
    schemaVersion: z.literal(SCHEMA_VERSION),
    id,
    title: sentence,
    objective: sentence,
    variables: z.array(variable),
    components: z.array(component),
});

/** 정답과 튜터 정책을 포함한 수업 원본의 구조 */
export const authorLessonSchema = z.strictObject({
    ...learnerLessonSchema.shape,
    assessment: z.array(assessmentItem),
    tutorPolicy: z.strictObject({
        strategy: z.literal('socratic'),
        allowDirectAnswer: z.boolean(),
    }),
});

/** 다른 형식 버전인지 먼저 구분할 때만 사용한다. */
export const versionedSchema = z.looseObject({ schemaVersion: z.number() });
