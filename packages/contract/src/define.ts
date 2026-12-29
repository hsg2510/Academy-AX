import { z } from 'zod';
import type {
    ComponentDefinition,
    ComponentSpec,
    JsonValue,
    QuestionSpec,
    ResolvedComponent,
    Result,
} from './component.js';
import { deepFreeze } from './freeze.js';
import { parse } from './parse.js';

const observation = z.json();

/**
 * 교과 개발자의 명세를 등록할 수 있는 정의로 바꾼다.
 * `unknown`으로 들어온 속성, 답, 정답을 검사한 뒤에만 개발자가 작성한 함수를 호출한다.
 *
 * @param spec 컴포넌트의 속성, 변수 연결, 계산, 채점 방법
 * @returns `LearningPlugin.components`에 넣을 컴포넌트 정의
 */
export function defineComponent<Props, Binding extends string = never, Answer = never, Key = never>(
    spec: ComponentSpec<Props, Binding, Answer, Key>
): ComponentDefinition {
    const { type, version, description, derive, question } = spec;
    return Object.freeze({
        type,
        version,
        description,
        bindings: Object.freeze([...spec.bindings]),
        resolve: (input: unknown): ReturnType<ComponentDefinition['resolve']> => {
            const props = parse(spec.props, input);
            if (!props.ok) return props;
            return {
                ok: true,
                value: {
                    ...(derive && { derive: (read) => observe(() => derive(props.value, read)) }),
                    ...(question && { createGrader: graderFactory(props.value, question) }),
                },
            };
        },
    });
}

/** 플러그인의 예외와 JSON으로 나타낼 수 없는 값이 엔진 밖으로 나가지 않게 한다. */
function observe(derive: () => JsonValue): Result<JsonValue, Error> {
    try {
        const parsed = observation.safeParse(derive());
        return parsed.success
            ? { ok: true, value: deepFreeze(parsed.data) }
            : { ok: false, error: new Error('관찰값을 JSON으로 나타낼 수 없습니다.') };
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
    }
}

function graderFactory<Props, Answer, Key>(
    props: Props,
    question: QuestionSpec<Props, Answer, Key>
): NonNullable<ResolvedComponent['createGrader']> {
    return (rawKey) => {
        const key = parse(question.key(props), rawKey);
        if (!key.ok) return key;
        return {
            ok: true,
            value: {
                grade: (rawAnswer) => {
                    const answer = parse(question.answer(props), rawAnswer);
                    if (!answer.ok) return answer;
                    return { ok: true, value: question.grade(props, answer.value, key.value) };
                },
            },
        };
    };
}
