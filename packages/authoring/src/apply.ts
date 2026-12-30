import type {
    AuthorLessonDefinition,
    ComponentNode,
    PropertyIssue,
    Result,
} from '@learning/contract';
import type { EditCommand } from './commands.js';

type Lesson = AuthorLessonDefinition;
interface Target {
    readonly type: string;
    readonly variableId?: string;
    readonly componentId?: string;
    readonly after?: string | null;
}
type Add = Extract<EditCommand, { type: 'addComponent' }>;
type Move = Extract<EditCommand, { type: 'moveComponent' }>;
type Update = Extract<EditCommand, { type: 'updateComponent' }>;
type Assess = Extract<EditCommand, { type: 'updateAssessment' }>;

/**
 * 명령을 순서대로 적용한 새 수업을 만든다. 원본은 바꾸지 않는다.
 * 대상이 있는지만 확인한다. 내용이 올바른지는 `validateLesson`이 검사한다.
 */
export function applyCommands(
    lesson: Lesson,
    commands: readonly EditCommand[]
): Result<Lesson, readonly PropertyIssue[]> {
    let current = lesson;
    for (const [index, command] of commands.entries()) {
        const next = applyCommand(current, command);
        if (!next) {
            const message = `수업에서 찾을 수 없습니다: ${describeTarget(command)}`;
            return { ok: false, error: [{ path: ['commands', index], message }] };
        }
        current = next;
    }
    return { ok: true, value: current };
}

/** @returns 바뀐 수업. 대상이 없으면 undefined */
function applyCommand(lesson: Lesson, command: EditCommand): Lesson | undefined {
    switch (command.type) {
        case 'updateLesson': {
            return { ...lesson, ...command.changes };
        }
        case 'addVariable': {
            return { ...lesson, variables: [...lesson.variables, command.variable] };
        }
        case 'updateVariable':
        case 'removeVariable': {
            return editVariable(lesson, command);
        }
        case 'addComponent': {
            return addComponent(lesson, command);
        }
        case 'updateComponent': {
            return updateComponent(lesson, command);
        }
        case 'moveComponent': {
            return moveComponent(lesson, command);
        }
        case 'removeComponent': {
            return removeComponent(lesson, command.componentId);
        }
        case 'updateAssessment': {
            return updateAssessment(lesson, command);
        }
    }
}

function editVariable(
    lesson: Lesson,
    command: Extract<EditCommand, { type: 'updateVariable' | 'removeVariable' }>
): Lesson | undefined {
    const variables = replace(
        lesson.variables,
        ({ id }) => id === command.variableId,
        (variable) =>
            command.type === 'removeVariable' ? [] : [{ ...variable, ...command.changes }]
    );
    return variables && { ...lesson, variables };
}

function addComponent(lesson: Lesson, { component, after, assessment }: Add): Lesson | undefined {
    const components = insertAfter(lesson.components, component, after);
    if (!components) return undefined;
    const added = assessment ? [{ componentId: component.id, ...assessment }] : [];
    return { ...lesson, components, assessment: [...lesson.assessment, ...added] };
}

function updateComponent(lesson: Lesson, { componentId, changes }: Update): Lesson | undefined {
    const components = replace(
        lesson.components,
        ({ id }) => id === componentId,
        (node) => [{ ...node, ...changes, props: { ...node.props, ...changes.props } }]
    );
    return components && { ...lesson, components };
}

function moveComponent(lesson: Lesson, { componentId, after }: Move): Lesson | undefined {
    const node = lesson.components.find(({ id }) => id === componentId);
    if (!node) return undefined;
    // 자기 자신의 뒤로 옮기라는 명령은 제자리에 둔다.
    if (after === componentId) return lesson;
    const others = lesson.components.filter((other) => other !== node);
    const components = insertAfter(others, node, after);
    return components && { ...lesson, components };
}

function removeComponent(lesson: Lesson, componentId: string): Lesson | undefined {
    const components = replace(
        lesson.components,
        ({ id }) => id === componentId,
        () => []
    );
    if (!components) return undefined;
    const assessment = lesson.assessment.filter((item) => item.componentId !== componentId);
    return { ...lesson, components, assessment };
}

function updateAssessment(lesson: Lesson, { componentId, changes }: Assess): Lesson | undefined {
    const assessment = replace(
        lesson.assessment,
        (item) => item.componentId === componentId,
        (item) => [{ ...item, ...changes }]
    );
    return assessment && { ...lesson, assessment };
}

/** 조건에 맞는 항목을 새 항목들로 바꾼다. 맞는 항목이 없으면 undefined */
function replace<T>(
    items: readonly T[],
    matches: (item: T) => boolean,
    update: (item: T) => readonly T[]
): readonly T[] | undefined {
    return items.some((item) => matches(item))
        ? items.flatMap((item) => (matches(item) ? update(item) : [item]))
        : undefined;
}

function insertAfter(
    components: readonly ComponentNode[],
    node: ComponentNode,
    after: string | null
): readonly ComponentNode[] | undefined {
    if (after === null) return [node, ...components];
    return replace(
        components,
        ({ id }) => id === after,
        (previous) => [previous, node]
    );
}

/** 명령에 적은 ID를 모은다. 예: `q2, intro` */
function describeTarget(command: EditCommand): string {
    const { variableId, componentId, after }: Target = command;
    return [variableId, componentId, after].filter((id) => typeof id === 'string').join(', ');
}
