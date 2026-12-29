import type { Grader, Result } from './component.js';
import { findDuplicates, relocate } from './issue.js';
import type { AssessmentItem, LessonIssue } from './lesson.js';
import type { InspectedComponent } from './component-check.js';

export interface InspectedAssessment {
    readonly graders: ReadonlyMap<string, Grader>;
    readonly issues: readonly LessonIssue[];
}

/** 문제와 평가 정보가 하나씩 짝을 이루는지 확인하고 채점기를 만든다. */
export function inspectAssessment(
    items: readonly AssessmentItem[],
    components: readonly InspectedComponent[]
): InspectedAssessment {
    const ids = items.map(({ componentId }) => componentId);
    const graders = new Map<string, Grader>();
    const issues = findDuplicates(ids, (index) => ['assessment', index, 'componentId']);
    for (const [index, item] of items.entries()) {
        // 중복된 평가 정보는 findDuplicates가 이미 알렸다.
        if (ids.indexOf(item.componentId) !== index) continue;
        const created = createGrader(item, index, components);
        if (!created) continue;
        if (created.ok) graders.set(item.componentId, created.value);
        else issues.push(...created.error);
    }
    return { graders, issues: [...issues, ...findMissing(items, components)] };
}

/** @returns 채점기 또는 평가 정보의 문제. 컴포넌트의 문제를 이미 알렸으면 undefined */
function createGrader(
    { componentId, key }: AssessmentItem,
    index: number,
    components: readonly InspectedComponent[]
): Result<Grader, readonly LessonIssue[]> | undefined {
    const targets = components.filter(({ node }) => node.id === componentId);
    const [target] = targets;
    if (targets.length > 1 || (target && !target.resolved)) return undefined;

    const path = ['assessment', index];
    const created = target?.resolved?.createGrader?.(key);
    if (!created) {
        const message = `${componentId}은(는) 채점할 수 있는 문제가 아닙니다.`;
        const issue = { code: 'unexpectedAssessment', message } as const;
        return { ok: false, error: [{ ...issue, path: [...path, 'componentId'] }] };
    }
    if (created.ok) return created;
    return {
        ok: false,
        error: relocate(created.error, 'invalidAssessmentKey', [...path, 'key']),
    };
}

function findMissing(
    items: readonly AssessmentItem[],
    components: readonly InspectedComponent[]
): LessonIssue[] {
    const assessed = new Set(items.map(({ componentId }) => componentId));
    return components.flatMap(({ node, resolved }, index): LessonIssue[] =>
        resolved?.createGrader && !assessed.has(node.id)
            ? [
                  {
                      code: 'missingAssessment',
                      path: ['components', index],
                      message: `문제 ${node.id}의 평가 정보가 없습니다.`,
                  },
              ]
            : []
    );
}
