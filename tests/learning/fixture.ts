import { readFileSync } from 'node:fs';
import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import {
    CONTRACT_VERSION,
    createRegistry,
    defineComponent,
    openLearnerLesson,
    validateLesson,
} from '@learning/contract';
import type {
    AuthorLesson,
    ComponentRegistry,
    LearningPlugin,
    LessonIssue,
    Result,
} from '@learning/contract';
import { createRuntime } from '@learning/runtime';
import type { LearningRuntime } from '@learning/runtime';
import { expect } from 'vitest';
import { z } from 'zod';

type Path = readonly (string | number)[];

const EXAMPLE = readFileSync(new URL('example-lesson.json', import.meta.url), 'utf8');

/** 명세의 ‘예시 수업’. 호출할 때마다 새 객체를 만든다. */
export function exampleLesson(): object {
    return JSON.parse(EXAMPLE) as object;
}

/** 수업의 한 위치만 바꾼다. 값이 undefined이면 속성을 삭제한다. */
export function change(path: Path, value?: unknown, lesson = exampleLesson()): object {
    let parent = lesson;
    for (const key of path.slice(0, -1)) parent = Reflect.get(parent, key) as object;
    const key = path.at(-1) ?? '';
    if (value === undefined) Reflect.deleteProperty(parent, key);
    else Reflect.set(parent, key, value);
    return lesson;
}

/** 연결한 값이 3일 때만 실패하는 컴포넌트 */
export const failingPlugin: LearningPlugin = {
    id: 'failing',
    contractVersion: CONTRACT_VERSION,
    components: [
        defineComponent({
            type: 'test.failsAtThree',
            version: 1,
            description: '실패 시험용',
            props: z.strictObject({}),
            bindings: ['value'],
            derive: (_props, read) => {
                if (read('value') === 3) throw new Error('3은 계산할 수 없다');
                return read('value');
            },
        }),
    ],
};

export const failingNode = {
    id: 'broken',
    type: 'test.failsAtThree',
    version: 1,
    props: {},
    bindings: { value: 'base' },
};

export const registry = createRegistry([basicPlugin, mathPlugin, failingPlugin]);

export function valid(input: unknown = exampleLesson(), using = registry): AuthorLesson {
    const result = validateLesson(using, input);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
}

export function problems(result: Result<unknown, readonly LessonIssue[]>): string[] {
    return result.ok ? [] : result.error.map(({ code, path }) => `${path.join('.')} ${code}`);
}

export function start(
    lesson = valid(),
    onListenerError: (error: unknown) => void = reportUnexpected
): LearningRuntime {
    return createRuntime(lesson.toLearner(), { onListenerError });
}

/** 전송을 흉내 내 JSON 문자열을 거친 뒤 다시 연다. */
export function reopen(lesson: AuthorLesson, using: ComponentRegistry = registry): LearningRuntime {
    const json = JSON.stringify(lesson.toLearner().definition);
    const opened = openLearnerLesson(using, JSON.parse(json));
    if (!opened.ok) throw new Error(JSON.stringify(opened.error));
    return createRuntime(opened.value, { onListenerError: reportUnexpected });
}

/** 구독자의 예외는 실행을 멈추지 않으므로 테스트 실패로 따로 남긴다. */
function reportUnexpected(error: unknown): void {
    expect.soft(error, '예상하지 못한 구독자 오류').toBeUndefined();
}
