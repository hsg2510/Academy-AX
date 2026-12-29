import 'server-only';
import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import source from '../../../contents/exponential-01.json';
import { components } from './components';

function load(): AuthorLesson {
    const result = validateLesson(components, source);
    if (result.ok) return result.value;
    const problems = result.error.map(
        ({ code, path, message }) => `${path.join('.')} ${code} ${message}`
    );
    throw new Error(`수업 파일을 실행할 수 없습니다.\n${problems.join('\n')}`);
}

/** 정답이 포함된 수업. 서버에서만 읽으며 브라우저에는 `toLearner()`의 결과를 보낸다. */
export const lesson = load();
