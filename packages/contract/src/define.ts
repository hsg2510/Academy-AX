import { z } from 'zod';
import type {
    BindingNames,
    ComponentDescription,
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
const jsonObject = z.record(z.string(), z.json());
const questionExample = z.object({ props: z.json(), key: z.json() });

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
    const { type, version, description, bindings, derive, screen, question } = spec;
    const summary = {
        type,
        version,
        description,
        ...(typeof bindings !== 'function' && { bindings: Object.freeze([...bindings]) }),
    };
    return Object.freeze({
        ...summary,
        describe: () => ({ ...summary, ...describeContent(spec) }),
        resolve: (input: unknown): ReturnType<ComponentDefinition['resolve']> => {
            const props = parse(spec.props, input);
            if (!props.ok) return props;
            return {
                ok: true,
                value: {
                    bindings: Object.freeze([...listBindings(bindings, props.value)]),
                    ...(derive && { derive: (read) => observe(() => derive(props.value, read)) }),
                    ...(screen && { screen: () => screen(props.value) }),
                    ...(question && { createGrader: graderFactory(props.value, question) }),
                },
            };
        },
    });
}

/**
 * 속성에 맞는 연결 자리의 이름을 구한다. 컴포넌트 정의와 화면이 같은 규칙을 쓴다.
 *
 * @param names 명세에 적은 이름 목록 또는 속성에서 이름을 구하는 함수
 * @param props 스키마 검사를 통과한 속성
 */
export function listBindings<Props, Binding extends string>(
    names: BindingNames<Props, Binding>,
    props: Props
): readonly Binding[] {
    return typeof names === 'function' ? names(props) : names;
}

/** 속성의 규격과 문제의 예시를 JSON 값으로 바꾼다. JSON Schema로 나타낼 수 없는 부분은 제한 없음으로 적는다. */
function describeContent<Props, Binding extends string, Answer, Key>({
    props,
    question,
}: ComponentSpec<Props, Binding, Answer, Key>): Pick<ComponentDescription, 'props' | 'example'> {
    const { $schema: _dialect, ...schema } = z.toJSONSchema(props, {
        io: 'input',
        unrepresentable: 'any',
    });
    return {
        props: jsonObject.parse(schema),
        ...(question && { example: questionExample.parse(question.example) }),
    };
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
