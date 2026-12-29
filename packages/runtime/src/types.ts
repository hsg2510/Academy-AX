import type { JsonValue, Result, VariableRejection } from '@learning/contract';

/** 실행 중인 수업에 요청할 수 있는 변경. 학생의 조작과 튜터의 제안이 같은 명령을 사용한다. */
export type RuntimeCommand =
    /** 변수 하나를 바꾼다. `variableId`는 바꿀 변수, `value`는 새 값이다. */
    | { readonly type: 'setVariable'; readonly variableId: string; readonly value: number }
    /** 모든 변수를 초깃값으로 되돌린다. */
    | { readonly type: 'reset' };

/** 특정 시점의 실행 상태. 읽기 전용이며 이후 변경에도 내용이 바뀌지 않는다. */
export interface RuntimeSnapshot {
    /** 상태가 바뀔 때마다 1씩 커지는 번호. 수업 리비전이나 패키지 버전과는 다르다. */
    readonly version: number;
    /** 변수 ID별 현재 값. 예: `{ base: 3 }` */
    readonly variables: Readonly<Record<string, number>>;
    /** 컴포넌트 ID별 관찰값. 관찰값을 계산하지 않는 컴포넌트는 포함하지 않는다. */
    readonly observations: Readonly<Record<string, JsonValue>>;
}

/** 명령을 거부한 이유. 어떤 이유로 거부해도 상태는 바뀌지 않는다. */
export type CommandRejection =
    /** 변수가 없거나 허용하지 않는 값이다. `variableId`는 요청한 변수의 ID다. */
    | { readonly code: 'unknownVariable' | VariableRejection; readonly variableId: string }
    /** 관찰값 계산에 실패했다. `componentId`는 실패한 컴포넌트, `cause`는 원래 오류다. */
    | { readonly code: 'derivationFailed'; readonly componentId: string; readonly cause: Error }
    /** 구독자에게 변경을 알리는 중이라 새 명령을 받을 수 없다. */
    | { readonly code: 'busy' }
    /** 이미 종료한 실행이다. */
    | { readonly code: 'disposed' };

/** 명령을 처리한 결과. */
export interface CommandOutcome {
    /** 상태가 실제로 바뀌었는지 여부. 현재 값과 같은 값을 요청하면 false다. */
    readonly changed: boolean;
    /** 명령을 처리한 뒤의 상태 */
    readonly snapshot: RuntimeSnapshot;
}

/** 실행 중인 수업 하나. 변수 상태를 소유하며 학생이나 Preview마다 따로 만든다. */
export interface LearningRuntime {
    /** 현재 상태를 읽는다. 상태가 바뀌기 전까지 같은 참조를 반환한다. */
    snapshot(): RuntimeSnapshot;
    /** 변경을 요청한다. 전부 반영하거나 전부 취소하며 예외를 던지지 않는다. */
    dispatch(command: RuntimeCommand): Result<CommandOutcome, CommandRejection>;
    /**
     * 상태가 바뀔 때마다 호출할 함수를 등록한다. 새 상태는 `snapshot()`으로 읽는다.
     * 반환한 함수를 호출하면 구독을 해제한다.
     */
    subscribe(listener: () => void): () => void;
    /** 실행을 종료하고 모든 구독을 해제한다. 마지막 상태는 계속 읽을 수 있다. */
    dispose(): void;
}

/** 실행을 만들 때 앱이 정하는 동작. */
export interface RuntimeOptions {
    /** 구독자가 던진 오류를 받는다. 상태 변경은 취소되지 않으므로 여기서 기록한다. 이 함수가 던진 오류는 무시한다. */
    readonly onListenerError: (error: unknown) => void;
}
