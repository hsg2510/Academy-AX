import type { LearnerLesson } from '@learning/contract';
import { LessonRuntime } from './lesson-runtime.js';
import type { LearningRuntime, RuntimeOptions } from './types.js';

/**
 * 학생용 수업을 초깃값으로 실행한다. 호출할 때마다 독립된 상태를 만든다.
 *
 * @param lesson 검증을 마친 학생용 수업
 * @param options 구독자 오류를 처리하는 방법
 */
export function createRuntime(lesson: LearnerLesson, options: RuntimeOptions): LearningRuntime {
    return new LessonRuntime(lesson, options);
}
