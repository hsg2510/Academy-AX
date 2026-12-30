import type {
    BindingNames,
    ComponentNode,
    Grade,
    JsonValue,
    NumberVariable,
    Result,
} from '@learning/contract';
import { listBindings } from '@learning/contract';
import { createElement } from 'react';
import type { ComponentType, ReactElement } from 'react';
import type { ZodType } from 'zod';

/** 화면에 연결한 변수 하나. 범위와 간격은 `definition`에서 읽는다. */
export interface VariableControl {
    readonly definition: NumberVariable;
    /** 엔진이 가진 현재 값 */
    readonly value: number;
    /** 엔진에 변경을 요청한다. 거부되면 값이 그대로이고 이유는 LearningView가 보여 준다. */
    readonly change: (value: number) => void;
}

/**
 * 판정을 받지 못한 이유. 오답과는 다르다.
 * - `rejected` 서버가 답의 형식이나 문제를 인정하지 않았다. 같은 답을 다시 보내도 결과가 같다.
 * - `unavailable` 서버에 연결하지 못했거나 응답을 읽을 수 없다. 다시 제출할 수 있다.
 */
export interface SubmissionFailure {
    readonly code: 'rejected' | 'unavailable';
}

export type SubmissionOutcome = Result<Grade, SubmissionFailure>;

/** 앱이 제공하는 채점 창구. 정답은 서버에 있으므로 화면은 이 함수로만 판정을 받는다. */
export type SubmitAnswer = (componentId: string, answer: JsonValue) => Promise<SubmissionOutcome>;

/**
 * 화면을 그릴 때마다 렌더러가 넘기는 값.
 *
 * @typeParam Binding 변수를 연결하는 자리의 이름
 * @typeParam Observation 엔진이 계산한 관찰값. 없으면 undefined
 */
export interface ViewContext<Binding extends string, Observation> {
    readonly observation: Observation;
    /** 연결한 변수를 읽는다. `bindings`에 선언한 이름만 받는다. */
    readonly variable: (binding: Binding) => VariableControl;
    /** 이 컴포넌트의 답을 제출한다. 실패도 결과로 받으며 예외가 발생하지 않는다. */
    readonly submit: (answer: JsonValue) => Promise<SubmissionOutcome>;
}

/** 컴포넌트의 화면이 받는 값. */
export interface ComponentViewProps<Props, Binding extends string, Observation> extends ViewContext<
    Binding,
    Observation
> {
    /** 수업에 적힌 컴포넌트 속성 */
    readonly props: Props;
}

/** 교과 개발자가 화면을 만들 때 작성하는 명세. `defineView`에 넘긴다. */
export interface ComponentViewSpec<Props, Binding extends string, Observation> {
    /** 표시할 컴포넌트의 종류. `defineComponent`에 적은 값과 같다. */
    readonly type: string;
    readonly version: number;
    /** 컴포넌트 정의에 넘긴 것과 같은 스키마 */
    readonly props: ZodType<Props>;
    /** 컴포넌트 정의에 넘긴 것과 같은 이름 */
    readonly bindings: BindingNames<Props, Binding>;
    /** 관찰값의 스키마. 관찰값을 계산하지 않는 컴포넌트는 `z.undefined()`를 넘긴다. */
    readonly observation: ZodType<Observation>;
    readonly View: ComponentType<ComponentViewProps<Props, Binding, Observation>>;
}

/** 특정 컴포넌트의 속성까지 정해져 바로 그릴 수 있는 화면. */
export type BoundView = (context: ViewContext<string, JsonValue | undefined>) => ReactElement;

/** 컴포넌트마다 다른 속성 타입을 감춘 화면 정의. 한 목록에 등록할 수 있다. */
export interface ComponentView {
    readonly type: string;
    readonly version: number;
    /** 수업에 적힌 컴포넌트에 맞춘다. 속성이나 연결이 화면의 계약과 다르면 undefined를 반환한다. */
    bind(node: ComponentNode): BoundView | undefined;
}

/** 화면 명세를 등록할 수 있는 정의로 바꾼다. */
export function defineView<Props, Binding extends string, Observation>(
    spec: ComponentViewSpec<Props, Binding, Observation>
): ComponentView {
    const { type, version, bindings, View } = spec;
    return Object.freeze({
        type,
        version,
        bind: (node: ComponentNode): BoundView | undefined => {
            const props = spec.props.safeParse(node.props);
            if (!props.success) return undefined;
            const names = listBindings(bindings, props.data);
            if (!names.every((name) => Object.hasOwn(node.bindings, name))) return undefined;

            return ({ observation, variable, submit }) =>
                createElement(View, {
                    props: props.data,
                    // 엔진과 화면이 서로 다른 관찰값을 약속했다면 배포한 코드의 오류이므로 예외로 알린다.
                    observation: spec.observation.parse(observation),
                    variable,
                    submit,
                });
        },
    });
}
