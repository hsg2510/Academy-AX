import type { JsonValue, Result } from './component.js';
import type { LessonComponent } from './lesson.js';

/**
 * 컴포넌트에 연결한 변수를 읽어 관찰값을 계산한다. 검증과 실행이 같은 방법을 사용한다.
 *
 * @param component 계산할 컴포넌트
 * @param variables 변수 ID별 현재 값
 * @returns 관찰값 또는 계산 오류. 관찰값이 없는 컴포넌트이면 undefined
 */
export function observeComponent(
    { node, resolved }: LessonComponent,
    variables: ReadonlyMap<string, number>
): Result<JsonValue, Error> | undefined {
    return resolved.derive?.((binding) => {
        const value = variables.get(node.bindings[binding] ?? '');
        if (value === undefined) throw new Error(`${binding}에 연결한 변수가 없습니다.`);
        return value;
    });
}
