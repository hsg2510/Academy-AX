import type { AuthorLesson, Grade, PropertyIssue, Result } from '@learning/contract';

/** 채점하지 못한 이유. 오답과는 다르며 제출 횟수로 세지 않는다. */
export type GradingRejection =
    /** 문제가 아니거나 수업에 없는 컴포넌트다. */
    | { readonly code: 'unknownQuestion' }
    /** 답의 형식이 틀렸거나 없는 선택지다. `issues`는 문제가 있는 위치와 설명이다. */
    | { readonly code: 'invalidAnswer'; readonly issues: readonly PropertyIssue[] };

/**
 * 학생의 답을 채점한다. 정답이 필요하므로 서버와 제작 검증에서만 호출한다.
 *
 * @param lesson 정답이 포함된 제작자용 수업
 * @param componentId 답을 제출한 문제의 컴포넌트 ID
 * @param answer 아직 검사하지 않은 학생의 답
 * @returns 정답 여부 또는 채점하지 못한 이유
 */
export function gradeAnswer(
    lesson: AuthorLesson,
    componentId: string,
    answer: unknown
): Result<Grade, GradingRejection> {
    const grader = lesson.findGrader(componentId);
    if (!grader) return { ok: false, error: { code: 'unknownQuestion' } };

    const graded = grader.grade(answer);
    return graded.ok
        ? graded
        : { ok: false, error: { code: 'invalidAnswer', issues: graded.error } };
}
