import type { ZodType } from 'zod';

/** JSON으로 저장하고 전송할 수 있는 값. 함수, undefined, NaN, 무한대는 포함하지 않는다. */
export type JsonValue =
    string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/**
 * 성공 또는 실패를 나타내는 결과. 예상할 수 있는 실패는 예외 대신 이 타입으로 반환한다.
 * `ok`를 먼저 확인해야 `value`나 `error`를 읽을 수 있다.
 *
 * @typeParam T 성공했을 때의 값
 * @typeParam E 실패했을 때의 이유
 */
export type Result<T, E> =
    { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

/** 속성, 답, 정답을 스키마로 검사했을 때 발견한 문제 하나. */
export interface PropertyIssue {
    /** 검사한 값 안에서 문제가 있는 위치. 예: `['options', 0, 'id']` */
    readonly path: readonly (string | number)[];
    /** 사람이 읽을 수 있는 문제 설명 */
    readonly message: string;
}

/**
 * 변수를 연결해야 하는 자리의 이름. 수업에서 모두 연결해야 하며 다른 이름은 연결할 수 없다.
 * 속성에 따라 이름이 달라지면 검사를 마친 속성을 받아 이름을 반환하는 순수 함수로 적는다.
 */
export type BindingNames<Props, Binding extends string> =
    readonly Binding[] | ((props: Props) => readonly Binding[]);

/** 답 하나를 채점한 결과. */
export interface Grade {
    /** 정답이면 `correct`, 오답이면 `incorrect`. 부분 점수는 아직 없다. */
    readonly verdict: 'correct' | 'incorrect';
}

/** 문제 하나를 올바르게 적은 예시. 정답은 이 속성의 정답 검사를 통과해야 한다. */
export interface QuestionExample<Props, Key> {
    readonly props: Props;
    readonly key: Key;
}

/**
 * 문제 컴포넌트가 답을 검사하고 채점하는 방법. 교과 개발자가 작성한다.
 *
 * @typeParam Props 컴포넌트 속성. 객관식이라면 질문과 선택지
 * @typeParam Answer 학생이 제출하는 답
 * @typeParam Key 채점 기준이 되는 정답
 */
export interface QuestionSpec<Props, Answer, Key> {
    /** 허용할 답의 스키마를 만든다. 속성을 받으므로 실제 선택지 ID만 허용할 수 있다. */
    readonly answer: (props: Props) => ZodType<Answer>;
    /** 허용할 정답의 스키마를 만든다. 없는 선택지를 정답으로 등록하는 실수를 막는다. */
    readonly key: (props: Props) => ZodType<Key>;
    /** 답을 정답과 비교해 판정한다. 같은 입력에는 항상 같은 결과를 반환해야 한다. */
    readonly grade: (props: Props, answer: Answer, key: Key) => Grade;
    /** 속성과 정답을 함께 적은 예시. 정답의 형식은 속성에 따라 달라져 규격 대신 예시로 저작 AI에 알린다. */
    readonly example: QuestionExample<Props, Key>;
}

/** 학생이 화면에서 읽는 문장 하나 */
export interface ScreenText {
    /** 속성 안의 위치. 예: `['options', 0, 'text']` */
    readonly path: readonly (string | number)[];
    readonly text: string;
    /** 문장의 쓰임. 안내문은 `guide`, 문제는 `question`, 선택지는 `option` */
    readonly role: 'guide' | 'question' | 'option';
}

/** 학생이 화면에서 읽고 조작하고 볼 수 있는 것. 문구가 화면과 맞는지 검토할 때 쓴다. */
export interface ScreenContent<Binding extends string = string> {
    /** 화면에 보이는 순서대로 적은 문장 */
    readonly texts?: readonly ScreenText[];
    /** 조작 장치. 화면에 적힌 이름과, 바꾸는 변수를 연결한 자리의 이름 */
    readonly controls?: readonly { readonly name: string; readonly binding: Binding }[];
    /** 정해진 값에서만 관찰할 수 있는 것. 예: x가 -1과 2일 때만 표시하면 `{ name: 'x', numbers: [-1, 2] }` */
    readonly values?: readonly { readonly name: string; readonly numbers: readonly number[] }[];
}

/**
 * 교과 개발자가 새 컴포넌트를 만들 때 작성하는 명세. `defineComponent`에 넘긴다.
 *
 * @typeParam Props 수업 JSON에 적는 컴포넌트 속성
 * @typeParam Binding 변수를 연결할 자리의 이름. 그래프라면 `'base'`
 * @typeParam Answer 학생이 제출하는 답. 문제가 아니면 쓰지 않는다.
 * @typeParam Key 채점 기준이 되는 정답. 문제가 아니면 쓰지 않는다.
 */
export interface ComponentSpec<Props, Binding extends string, Answer, Key> {
    /** 컴포넌트 종류를 구분하는 이름. 예: `math.functionGraph` */
    readonly type: string;
    /** 속성과 동작 계약의 버전. npm 패키지 버전과는 별개다. */
    readonly version: number;
    /** 컴포넌트의 용도. 이후 저작 AI가 컴포넌트를 고를 때 참고한다. */
    readonly description: string;
    /**
     * 수업 JSON의 속성을 검사하는 스키마. `z.strictObject`로 만든다.
     * `z.object`는 정의에 없는 속성을 통과시켜 학생용 수업에 남긴다.
     */
    readonly props: ZodType<Props>;
    /** 변수를 연결해야 하는 자리의 이름 */
    readonly bindings: BindingNames<Props, Binding>;
    /**
     * 현재 변수로 관찰값을 계산한다. 예: 밑이 3이고 x가 2이면 9
     * 보여 줄 계산값이 없는 컴포넌트는 생략한다.
     * `read`는 연결한 변수의 현재 값을 읽으며 `bindings`에 선언한 이름만 받는다.
     */
    readonly derive?: (props: Props, read: (binding: Binding) => number) => JsonValue;
    /**
     * 학생이 화면에서 읽고 조작하고 볼 수 있는 것을 알려 준다.
     * 생략하면 이 컴포넌트의 문장은 검토하지 않고, 다른 문장이 화면과 맞는지도 코드로 확인하지 않는다.
     */
    readonly screen?: (props: Props) => ScreenContent<Binding>;
    /** 답을 받고 채점하는 방법. 문제가 아닌 컴포넌트는 생략한다. */
    readonly question?: QuestionSpec<Props, Answer, Key>;
}

/** 특정 문제의 속성과 정답이 이미 정해진 채점기. 정답을 알고 있으므로 서버에서만 사용한다. */
export interface Grader {
    /** 답의 형식을 검사한 뒤 채점한다. 형식이 틀리면 오답으로 세지 않고 문제 위치를 반환한다. */
    grade(answer: unknown): Result<Grade, readonly PropertyIssue[]>;
}

/** 속성 검사를 통과해 바로 계산하고 채점할 수 있는 컴포넌트. */
export interface ResolvedComponent {
    /** 이 속성에서 변수를 연결해야 하는 자리의 이름 목록 */
    readonly bindings: readonly string[];
    /** 관찰값을 계산한다. 계산 중 발생한 예외는 실패 결과로 반환한다. 관찰값이 없으면 생략된다. */
    readonly derive?: (read: (binding: string) => number) => Result<JsonValue, Error>;
    /** 학생이 화면에서 읽고 조작하고 볼 수 있는 것을 구한다. 컴포넌트가 알려 주지 않으면 생략된다. */
    readonly screen?: () => ScreenContent;
    /** 정답을 검사하고 채점기를 만든다. 문제가 아닌 컴포넌트에서는 생략된다. */
    readonly createGrader?: (key: unknown) => Result<Grader, readonly PropertyIssue[]>;
}

/** 컴포넌트를 수업에 적는 방법. 저작 AI에 보낼 수 있도록 JSON 값만 담는다. */
export interface ComponentDescription extends Pick<
    ComponentDefinition,
    'type' | 'version' | 'description' | 'bindings'
> {
    /** 속성의 JSON Schema. 스키마로 나타낼 수 없는 조건은 빠지므로 검사는 `resolve`로 한다. */
    readonly props: Readonly<Record<string, JsonValue>>;
    /** 속성과 정답의 예시. 문제가 아닌 컴포넌트에서는 생략된다. */
    readonly example?: QuestionExample<JsonValue, JsonValue>;
}

/**
 * 레지스트리에 등록하는 컴포넌트 정의. 컴포넌트마다 다른 속성 타입을 감춰
 * 텍스트, 그래프, 객관식을 한 목록에서 다룰 수 있게 한다.
 */
export interface ComponentDefinition {
    /** 컴포넌트 종류를 구분하는 이름 */
    readonly type: string;
    /** 속성과 동작 계약의 버전. `type`과 함께 컴포넌트를 찾는 키가 된다. */
    readonly version: number;
    /** 컴포넌트의 용도 */
    readonly description: string;
    /** 변수를 연결해야 하는 자리의 이름 목록. 속성에 따라 달라지는 컴포넌트에서는 생략된다. */
    readonly bindings?: readonly string[];
    /** 수업 JSON에서 읽은 속성을 검사하고, 통과하면 실행할 수 있는 컴포넌트를 반환한다. */
    resolve(props: unknown): Result<ResolvedComponent, readonly PropertyIssue[]>;
    /** 저작 AI에 보낼 규격을 만든다. */
    describe(): ComponentDescription;
}
