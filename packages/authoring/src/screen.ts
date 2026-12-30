import type { AssessmentItem, AuthorLesson, ScreenContent, ScreenText } from '@learning/contract';

/** 학생에게 보이는 문장 하나 */
export interface Sentence {
    /** 수업 안에서 문장을 구분하는 ID. 예: `q1.assessment.hints.0` */
    readonly id: string;
    readonly componentId: string;
    /** 컴포넌트 안의 위치. `compareLessons`의 위치와 같다. 예: `['props', 'text']` */
    readonly path: readonly (string | number)[];
    readonly role: ScreenText['role'] | 'hint' | 'explanation';
    readonly text: string;
}

/** 학생이 값을 바꾸는 장치 */
export interface Control {
    /** 화면에 적힌 이름 */
    readonly name: string;
    readonly min: number;
    readonly max: number;
    readonly step: number;
}

/** 정해진 값에서만 관찰할 수 있는 것 */
export interface Observable {
    readonly name: string;
    readonly numbers: readonly number[];
}

/** 학생이 화면에서 읽고 조작하고 볼 수 있는 것 */
export interface LessonScreen {
    /** 화면의 순서대로 적은 문장. 문제의 힌트와 해설은 그 문제의 바로 뒤에 있다. */
    readonly sentences: readonly Sentence[];
    readonly controls: readonly Control[];
    readonly values: readonly Observable[];
    /** 모든 컴포넌트가 화면에 보이는 것을 알려 줬는지 여부. 아니면 빠진 장치나 값이 있을 수 있다. */
    readonly complete: boolean;
}

/** 수업에서 학생에게 보이는 문장과 조작 장치, 볼 수 있는 값을 모은다. 제목과 학습 목표는 넣지 않는다. */
export function describeScreen(lesson: AuthorLesson): LessonScreen {
    const { components, variables, assessment } = lesson.definition;
    const resolved = new Map(
        lesson.toLearner().components.map((item) => [item.node.id, item.resolved.screen?.()])
    );
    return {
        sentences: components.flatMap(({ id }) => [
            ...listTexts(id, resolved.get(id)),
            ...listAssessment(assessment.find(({ componentId }) => componentId === id)),
        ]),
        controls: components.flatMap(({ id, bindings }) =>
            (resolved.get(id)?.controls ?? []).flatMap(({ name, binding }) => {
                const variable = variables.find((item) => item.id === bindings[binding]);
                if (!variable) return [];
                const { min, max, step } = variable;
                return [{ name, min, max, step }];
            })
        ),
        values: components.flatMap(({ id }) => resolved.get(id)?.values ?? []),
        complete: components.every(({ id }) => resolved.get(id) !== undefined),
    };
}

function listTexts(componentId: string, screen: ScreenContent | undefined): Sentence[] {
    return (screen?.texts ?? []).map(({ path, text, role }) =>
        sentence(componentId, ['props', ...path], role, text)
    );
}

function listAssessment(item: AssessmentItem | undefined): Sentence[] {
    if (!item) return [];
    const { componentId, hints, explanation } = item;
    return [
        ...hints.map((hint, index) =>
            sentence(componentId, ['assessment', 'hints', index], 'hint', hint)
        ),
        sentence(componentId, ['assessment', 'explanation'], 'explanation', explanation),
    ];
}

function sentence(
    componentId: string,
    path: Sentence['path'],
    role: Sentence['role'],
    text: string
): Sentence {
    return { id: [componentId, ...path].join('.'), componentId, path, role, text };
}
