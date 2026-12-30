import type { AuthorLesson, PropertyIssue } from '@learning/contract';
import { createRuntime } from '@learning/runtime';

/**
 * 변수마다 최솟값과 최댓값으로 바꿔 수업을 계산해 본다. 다른 변수는 초깃값에 둔다.
 * 수업 검증은 초깃값만 계산하므로, 학생이 끝까지 조작했을 때의 실패를 여기에서 찾는다.
 */
export function inspectRanges(lesson: AuthorLesson): PropertyIssue[] {
    const runtime = createRuntime(lesson.toLearner(), { onListenerError: ignore });
    return lesson.definition.variables.flatMap((variable, index) =>
        (['min', 'max'] as const).flatMap((edge): PropertyIssue[] => {
            const value = variable[edge];
            const tried = runtime.dispatch({
                type: 'setVariable',
                variableId: variable.id,
                value,
            });
            runtime.dispatch({ type: 'reset' });
            if (tried.ok) return [];
            const reason =
                tried.error.code === 'derivationFailed'
                    ? tried.error.cause.message
                    : tried.error.code;
            const message = `변수 ${variable.id}의 값이 ${String(value)}이면 계산할 수 없습니다. ${reason}`;
            return [{ path: ['variables', index, edge], message }];
        })
    );
}

function ignore(): void {
    // 알릴 구독자가 없다.
}
