import 'server-only';
import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import exponential from '../../contents/exponential-01.json';
import mixedFunctions from '../../contents/mixed-functions-01.json';
import { components } from './components';

/** 앱의 첫 화면에서 여는 수업 */
export const FIRST_LESSON_ID = exponential.id;

function load(source: unknown): AuthorLesson {
    const result = validateLesson(components, source);
    if (result.ok) return result.value;
    const problems = result.error.map(
        ({ code, path, message }) => `${path.join('.')} ${code} ${message}`
    );
    throw new Error(`수업 파일을 실행할 수 없습니다.\n${problems.join('\n')}`);
}

/** 정답이 포함된 수업. 서버에서만 읽고 브라우저에 보낼 범위는 각 앱이 결정한다. */
const lessons = new Map(
    [exponential, mixedFunctions].map((source) => [source.id, load(source)] as const)
);

export const lessonIds: readonly string[] = [...lessons.keys()];

export function findLesson(id: string): AuthorLesson | undefined {
    return lessons.get(id);
}
