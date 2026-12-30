import {
    CONTRACT_VERSION,
    createRegistry,
    defineComponent,
    validateLesson,
} from '@learning/contract';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { exampleLesson, change, problems, start, valid } from './fixture.js';

/** 속성 `names`에 적은 이름마다 변수를 하나씩 연결한다. */
const registry = createRegistry([
    {
        id: 'names',
        contractVersion: CONTRACT_VERSION,
        components: [
            defineComponent({
                type: 'test.names',
                version: 1,
                description: '연결할 자리 시험용',
                props: z.strictObject({ names: z.array(z.string()) }),
                bindings: ({ names }) => names,
                derive: ({ names }, read) => names.map((name) => read(name)),
            }),
        ],
    },
]);

function lessonWith(names: unknown, bindings: Readonly<Record<string, string>>): object {
    const node = { id: 'names', type: 'test.names', version: 1, props: { names }, bindings };
    return change(['components'], [node], change(['assessment'], [], exampleLesson()));
}

it.each([
    ['적은 이름을 모두 연결', ['a', 'b'], { a: 'base', b: 'base' }, []],
    [
        '적지 않은 이름을 연결',
        ['a'],
        { a: 'base', b: 'base' },
        ['components.0.bindings.b unknownBinding'],
    ],
    [
        '적은 이름을 연결하지 않음',
        ['a', 'b'],
        { a: 'base' },
        ['components.0.bindings.b missingBinding'],
    ],
    ['이름이 없음', [], {}, []],
    ['속성의 형식이 틀림', 3, { a: 'base' }, ['components.0.props.names invalidProps']],
])('LEARN-ENGINE-22 속성에 맞는 자리만 연결한다: %s', (_name, names, bindings, expected) => {
    expect(problems(validateLesson(registry, lessonWith(names, bindings)))).toEqual(expected);
});

it('LEARN-ENGINE-22 속성에 적은 자리마다 연결한 변수를 읽는다', () => {
    const lesson = valid(lessonWith(['a', 'b'], { a: 'base', b: 'base' }), registry);
    const runtime = start(lesson);
    runtime.dispatch({ type: 'setVariable', variableId: 'base', value: 3 });
    expect(runtime.snapshot().observations['names']).toEqual([3, 3]);
});

it('LEARN-ENGINE-22 속성이 틀려도 없는 변수에 연결한 문제는 함께 알린다', () => {
    expect(problems(validateLesson(registry, lessonWith(3, { a: 'rate' })))).toEqual([
        'components.0.props.names invalidProps',
        'components.0.bindings.a unknownVariable',
    ]);
});
