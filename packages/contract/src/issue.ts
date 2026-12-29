import type { PropertyIssue } from './component.js';
import type { LessonIssue, LessonIssueCode } from './lesson.js';

type Path = LessonIssue['path'];

/** 컴포넌트 안의 위치를 수업 전체에서 찾을 수 있는 위치로 바꾼다. */
export function relocate(
    issues: readonly PropertyIssue[],
    code: LessonIssueCode,
    parent: Path = []
): LessonIssue[] {
    return issues.map(({ path, message }) => ({ code, path: [...parent, ...path], message }));
}

/** 두 번째로 나온 ID부터 문제로 알린다. */
export function findDuplicates(
    ids: readonly string[],
    pathOf: (index: number) => Path
): LessonIssue[] {
    return ids.flatMap((id, index): LessonIssue[] =>
        ids.indexOf(id) === index
            ? []
            : [
                  {
                      code: 'duplicateId',
                      path: pathOf(index),
                      message: `${id}을(를) 두 번 사용했습니다.`,
                  },
              ]
    );
}
