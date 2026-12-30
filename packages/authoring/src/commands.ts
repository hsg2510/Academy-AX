import type {
    AssessmentItem,
    AuthorLessonDefinition,
    ComponentNode,
    NumberVariable,
} from '@learning/contract';
import { z } from 'zod';

/** 제안 하나에 넣을 수 있는 명령의 최대 개수 */
export const MAX_COMMANDS = 20;

const id = z.string();

const numberVariable = z.strictObject({
    id,
    type: z.literal('number'),
    initial: z.number(),
    min: z.number(),
    max: z.number(),
    step: z.number(),
}) satisfies z.ZodType<NumberVariable>;

const componentNode = z.strictObject({
    id,
    type: z.string(),
    version: z.number(),
    props: z.record(z.string(), z.json()),
    bindings: z.record(z.string(), z.string()),
}) satisfies z.ZodType<ComponentNode>;

const assessment = z.strictObject({
    key: z.json(),
    hints: z.array(z.string()),
    explanation: z.string(),
}) satisfies z.ZodType<Omit<AssessmentItem, 'componentId'>>;

/** 이 컴포넌트의 바로 뒤에 놓는다. `null`이면 맨 앞에 놓는다. */
const after = id.nullable();

const editCommand = z.discriminatedUnion('type', [
    /** 제목이나 학습 목표를 바꾼다. */
    z.strictObject({
        type: z.literal('updateLesson'),
        changes: z.strictObject({ title: z.string(), objective: z.string() }).exactPartial(),
    }),
    /** 변수를 목록의 끝에 추가한다. */
    z.strictObject({ type: z.literal('addVariable'), variable: numberVariable }),
    /** 변수의 초깃값, 범위, 간격 가운데 적은 것만 바꾼다. */
    z.strictObject({
        type: z.literal('updateVariable'),
        variableId: id,
        changes: numberVariable.omit({ id: true, type: true }).exactPartial(),
    }),
    z.strictObject({ type: z.literal('removeVariable'), variableId: id }),
    /** 컴포넌트를 추가한다. 문제라면 평가 정보도 함께 적는다. */
    z.strictObject({
        type: z.literal('addComponent'),
        after,
        component: componentNode,
        assessment: assessment.exactOptional(),
    }),
    /** `props`는 적은 속성만 바꾼다. `bindings`는 적으면 연결 전체를 바꾼다. */
    z.strictObject({
        type: z.literal('updateComponent'),
        componentId: id,
        changes: componentNode.pick({ props: true, bindings: true }).exactPartial(),
    }),
    z.strictObject({ type: z.literal('moveComponent'), componentId: id, after }),
    /** 컴포넌트와 평가 정보를 함께 삭제한다. */
    z.strictObject({ type: z.literal('removeComponent'), componentId: id }),
    /** 정답, 힌트, 해설 가운데 적은 것만 바꾼다. */
    z.strictObject({
        type: z.literal('updateAssessment'),
        componentId: id,
        changes: assessment.exactPartial(),
    }),
]);

/** 수업의 한 부분을 바꾸는 명령. 바꿀 대상을 ID로 지정한다. */
export type EditCommand = z.infer<typeof editCommand>;

/** 수업 ID, 형식 버전, 튜터 정책은 코드가 정하므로 받지 않는다. */
const lessonContent = z.strictObject({
    title: z.string(),
    objective: z.string(),
    variables: z.array(numberVariable),
    components: z.array(componentNode).min(1),
    assessment: z.array(assessment.extend({ componentId: id })),
}) satisfies z.ZodType<Omit<AuthorLessonDefinition, 'schemaVersion' | 'id' | 'tutorPolicy'>>;

/** 새 수업에서 생성기가 정할 수 있는 내용 */
export type LessonContent = z.infer<typeof lessonContent>;

/** 요청이 모호해 교사에게 되묻는 말 */
const question = z.strictObject({ kind: z.literal('question'), text: z.string().trim().min(1) });

/** 수업을 고칠 때 받을 수 있는 응답 */
export const editGeneration = z.discriminatedUnion('kind', [
    /** 적은 순서대로 적용할 명령 */
    z.strictObject({
        kind: z.literal('edit'),
        commands: z.array(editCommand).min(1).max(MAX_COMMANDS),
    }),
    question,
]);

/** 새 수업을 만들 때 받을 수 있는 응답 */
export const createGeneration = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('create'), lesson: lessonContent }),
    question,
]);

/** 생성기 어댑터가 만들어야 하는 응답. 받은 값은 다시 검사한다. */
export type Generation = z.infer<typeof editGeneration> | z.infer<typeof createGeneration>;
