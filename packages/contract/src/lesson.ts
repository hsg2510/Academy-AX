import type { Grader, JsonValue, ResolvedComponent } from './component.js';

/** 학생이 바꿀 수 있는 숫자 변수의 정의. 예: 지수함수의 밑 */
export interface NumberVariable {
    /** 수업 안에서 변수를 구분하는 ID */
    readonly id: string;
    /** 변수 종류. 현재는 숫자만 지원한다. */
    readonly type: 'number';
    /** 실행을 시작하거나 초기화했을 때의 값 */
    readonly initial: number;
    /** 허용하는 가장 작은 값. 이 값도 포함한다. */
    readonly min: number;
    /** 허용하는 가장 큰 값. 이 값도 포함한다. */
    readonly max: number;
    /** 값의 간격. `min`부터 이 간격만큼 떨어진 값만 허용한다. */
    readonly step: number;
}

/** 수업에 배치한 컴포넌트 하나. */
export interface ComponentNode {
    /** 수업 안에서 컴포넌트를 구분하는 ID. 부분 수정을 해도 유지한다. */
    readonly id: string;
    /** 사용할 컴포넌트의 종류. 레지스트리에 등록되어 있어야 한다. */
    readonly type: string;
    /** 사용할 컴포넌트 계약의 버전 */
    readonly version: number;
    /** 컴포넌트에 전달할 속성. 학생에게 공개되므로 정답을 넣지 않는다. */
    readonly props: Readonly<Record<string, JsonValue>>;
    /** 연결할 자리의 이름과 변수 ID의 짝. 예: `{ base: 'base' }` */
    readonly bindings: Readonly<Record<string, string>>;
}

/** 문제 하나의 정답과 지도 자료. 학생에게 보내지 않는다. */
export interface AssessmentItem {
    /** 채점할 문제 컴포넌트의 ID */
    readonly componentId: string;
    /** 정답. 형식은 문제 컴포넌트의 `QuestionSpec.key`가 정한다. */
    readonly key: JsonValue;
    /** 순서대로 공개할 힌트. 없으면 빈 배열이다. */
    readonly hints: readonly string[];
    /** 정답에 대한 해설 */
    readonly explanation: string;
}

/** 학생에게 보내도 되는 수업 내용. 정답, 힌트, 해설, 튜터 정책이 없다. */
export interface LearnerLessonDefinition {
    /** 수업 문서 형식의 버전 */
    readonly schemaVersion: 2;
    /** 수업을 구분하는 ID */
    readonly id: string;
    /** 학생에게 보이는 수업 제목 */
    readonly title: string;
    /** 수업에서 배우는 목표 */
    readonly objective: string;
    /** 수업에서 사용하는 변수 */
    readonly variables: readonly NumberVariable[];
    /** 화면에 보여 줄 순서대로 나열한 컴포넌트 */
    readonly components: readonly ComponentNode[];
}

/** 제작자와 서버만 다루는 수업 원본. 학생용 내용에 정답과 튜터 정책을 더한다. */
export interface AuthorLessonDefinition extends LearnerLessonDefinition {
    /** 문제별 평가 정보. 모든 문제 컴포넌트에 하나씩 있어야 한다. */
    readonly assessment: readonly AssessmentItem[];
    /**
     * 튜터가 학생을 지도하는 방식
     * - `strategy` 지도 전략. `socratic`은 질문으로 스스로 답을 찾게 한다.
     * - `allowDirectAnswer` 튜터가 정답을 바로 알려 줘도 되는지 여부
     */
    readonly tutorPolicy: { readonly strategy: 'socratic'; readonly allowDirectAnswer: boolean };
}

/** 수업 검증에서 발견할 수 있는 문제의 종류. */
export type LessonIssueCode =
    /** 문서 구조나 값의 형식이 틀렸거나 정의에 없는 속성이 있다. */
    | 'malformed'
    /** 지원하지 않는 수업 문서 형식이다. */
    | 'unsupportedSchemaVersion'
    /** 같은 ID를 두 번 사용했거나 한 문제에 평가 정보가 두 개 있다. */
    | 'duplicateId'
    /** 등록되지 않은 컴포넌트 종류다. */
    | 'unknownComponentType'
    /** 컴포넌트 종류는 있지만 해당 버전을 지원하지 않는다. */
    | 'unsupportedComponentVersion'
    /** 컴포넌트 속성이 스키마와 맞지 않는다. */
    | 'invalidProps'
    /** 컴포넌트에 필요한 변수 연결이 없다. */
    | 'missingBinding'
    /** 컴포넌트가 선언하지 않은 자리에 변수를 연결했다. */
    | 'unknownBinding'
    /** 수업에 없는 변수를 연결했다. */
    | 'unknownVariable'
    /** 변수의 범위, 간격 또는 초깃값이 규칙에 맞지 않는다. */
    | 'invalidVariable'
    /** 문제 컴포넌트에 평가 정보가 없다. */
    | 'missingAssessment'
    /** 문제가 아니거나 없는 컴포넌트에 평가 정보가 있다. */
    | 'unexpectedAssessment'
    /** 정답이 문제와 맞지 않는다. 예: 없는 선택지를 정답으로 지정 */
    | 'invalidAssessmentKey'
    /** 초깃값으로 관찰값을 계산하지 못했다. */
    | 'derivationFailed';

/** 수업 검증에서 발견한 문제 하나. */
export interface LessonIssue {
    /** 프로그램이 구분할 수 있는 문제 종류 */
    readonly code: LessonIssueCode;
    /** 수업 문서 안의 위치. 예: `['components', 0, 'type']` */
    readonly path: readonly (string | number)[];
    /** 교사나 개발자에게 보여 줄 문제 설명 */
    readonly message: string;
}

/** 수업에 적힌 컴포넌트와 검증하면서 준비한 실행 기능의 짝. */
export interface LessonComponent {
    /** 수업 문서에 적힌 원래 내용 */
    readonly node: ComponentNode;
    /** 속성 검사를 마쳐 계산할 수 있는 컴포넌트 */
    readonly resolved: ResolvedComponent;
}

// 패키지 안의 검증 코드에만 생성자를 넘긴다. index.ts에서 내보내지 않는다.
export let createLearnerLesson: (
    definition: LearnerLessonDefinition,
    components: readonly LessonComponent[]
) => LearnerLesson;
export let createAuthorLesson: (
    definition: AuthorLessonDefinition,
    components: readonly LessonComponent[],
    graders: ReadonlyMap<string, Grader>
) => AuthorLesson;

/**
 * 검증을 마친 학생용 수업. `createRuntime`은 이 타입만 받는다.
 * 검증 함수만 만들 수 있다. 비공개 필드가 구조가 같은 객체의 대입을 막는다.
 */
export class LearnerLesson {
    /** JSON으로 바꿔 학생 브라우저에 보낼 수 있는 수업 내용 */
    readonly definition: LearnerLessonDefinition;
    readonly #components: readonly LessonComponent[];

    static {
        createLearnerLesson = (definition, components) => new LearnerLesson(definition, components);
    }

    /** 외부에서 `new`로 만들 수 없다. `openLearnerLesson`이나 `toLearner`를 사용한다. */
    private constructor(
        definition: LearnerLessonDefinition,
        components: readonly LessonComponent[]
    ) {
        this.definition = definition;
        this.#components = components;
    }

    /** 실행에 사용할 컴포넌트. 수업 문서와 순서가 같다. */
    get components(): readonly LessonComponent[] {
        return this.#components;
    }
}

/**
 * 검증을 마친 제작자용 수업. 정답이 들어 있으므로 서버와 제작 검증에서만 사용한다.
 * `LearnerLesson`과 마찬가지로 검증 함수만 만들 수 있다.
 */
export class AuthorLesson {
    /** 정답과 튜터 정책이 포함된 수업 원본 */
    readonly definition: AuthorLessonDefinition;
    readonly #components: readonly LessonComponent[];
    readonly #graders: ReadonlyMap<string, Grader>;

    static {
        createAuthorLesson = (definition, components, graders) =>
            new AuthorLesson(definition, components, graders);
    }

    /** 외부에서 `new`로 만들 수 없다. `validateLesson`을 사용한다. */
    private constructor(
        definition: AuthorLessonDefinition,
        components: readonly LessonComponent[],
        graders: ReadonlyMap<string, Grader>
    ) {
        this.definition = definition;
        this.#components = components;
        this.#graders = graders;
    }

    /** 정답, 힌트, 해설, 튜터 정책을 제거한 학생용 수업을 반환한다. */
    toLearner(): LearnerLesson {
        // 원본에 속성이 추가돼도 자동으로 공개되지 않도록 공개할 속성을 하나씩 고른다.
        const { schemaVersion, id, title, objective, variables, components } = this.definition;
        return createLearnerLesson(
            Object.freeze({ schemaVersion, id, title, objective, variables, components }),
            this.#components
        );
    }

    /** 문제의 채점기를 찾는다. 문제가 아니거나 없는 컴포넌트이면 undefined를 반환한다. */
    findGrader(componentId: string): Grader | undefined {
        return this.#graders.get(componentId);
    }
}
