import type {
    AuthorLesson,
    AuthorLessonDefinition,
    ComponentDescription,
    ComponentRegistry,
    PropertyIssue,
    Result,
} from '@learning/contract';

/** 교사의 수정 요청 하나 */
export interface EditRequest {
    /** 교사가 채팅에 적은 문장 */
    readonly text: string;
    /** 고칠 수업. 제안을 만들어도 바뀌지 않는다. */
    readonly lesson: AuthorLesson;
}

/** 교사의 새 수업 요청 하나 */
export interface CreateRequest {
    /** 교사가 채팅에 적은 문장 */
    readonly text: string;
    /** 새 수업에 붙일 ID. 생성기는 정할 수 없다. */
    readonly lessonId: string;
}

/** 생성기에 전달하는 정보 */
export interface GenerationContext {
    /** 앞뒤 공백을 뺀 요청 문장 */
    readonly text: string;
    /** 고칠 수업의 원본. 새 수업을 만들 때는 null이다. */
    readonly lesson: AuthorLessonDefinition | null;
    /** 수업에 넣을 수 있는 컴포넌트의 규격 */
    readonly components: readonly ComponentDescription[];
    readonly limits: GenerationLimits;
}

/** 넘으면 제안을 거부하는 최대 개수 */
export interface GenerationLimits {
    /** 응답 하나에 적을 수 있는 명령 */
    readonly commands: number;
    /** 명령을 적용한 수업의 컴포넌트 */
    readonly components: number;
    /** 명령을 적용한 수업의 변수 */
    readonly variables: number;
}

/** 요청 문장을 수정 명령이나 새 수업으로 바꾸는 외부 작업. 모델이나 고정 응답이 구현한다. */
export interface GenerationPort {
    /**
     * `lesson`이 있으면 `edit`, null이면 `create`로 답한다. 어느 쪽이든 `question`으로 되물을 수 있다.
     *
     * @returns `Generation` 형식의 응답. 신뢰하지 않고 다시 검사하므로 타입은 `unknown`이다.
     */
    readonly generate: (context: GenerationContext) => Promise<unknown>;
}

/** 요청을 처리한 결과 */
export type EditOutcome =
    /** 모든 검사를 통과한 수업. 교사가 확인하기 전까지는 제안이다. */
    | { readonly kind: 'proposal'; readonly lesson: AuthorLesson }
    /** 요청이 모호해 교사에게 되묻는 말 */
    | { readonly kind: 'question'; readonly text: string };

/** 제안을 만들지 못한 이유의 종류. 어떤 이유든 넘긴 수업은 바뀌지 않는다. */
export type EditRejectionCode =
    /** 요청 문장이 비었거나 너무 길다. */
    | 'invalidRequest'
    /** 생성기가 응답하지 못했다. */
    | 'generationFailed'
    /** 응답이 정해진 명령 형식과 다르다. */
    | 'malformedResponse'
    /** 명령이 수업에 없는 대상을 가리킨다. */
    | 'commandFailed'
    /** 컴포넌트나 변수가 너무 많아진다. */
    | 'limitExceeded'
    /** 명령을 적용한 수업이 검사를 통과하지 못했다. */
    | 'invalidLesson'
    /** 명령을 적용해도 달라지는 내용이 없다. */
    | 'noChange';

export interface EditRejection {
    readonly code: EditRejectionCode;
    /** 문제가 있는 위치와 설명. 하나 이상 있다. */
    readonly issues: readonly PropertyIssue[];
}

/** 수업을 고치거나 새로 만드는 제안을 만든다. 상태가 없으며 저장하지 않는다. */
export interface Authoring {
    /** 요청을 제안으로 바꾼다. 예상할 수 있는 실패는 모두 결과로 반환한다. */
    propose(request: EditRequest): Promise<Result<EditOutcome, EditRejection>>;
    /** 새 수업을 제안한다. 검사와 실패 처리는 `propose`와 같다. */
    create(request: CreateRequest): Promise<Result<EditOutcome, EditRejection>>;
}

export interface AuthoringOptions {
    /** 수업에서 사용할 수 있는 컴포넌트 */
    readonly components: ComponentRegistry;
    readonly generation: GenerationPort;
    /** 교사에게 보여 줄 수 없는 생성기의 오류를 기록한다. */
    readonly onError: (error: unknown) => void;
}
