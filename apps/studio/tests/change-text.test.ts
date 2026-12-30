import { compareLessons } from '@learning/authoring';
import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import { expect, it } from 'vitest';
import example from '../../../contents/exponential-01.json';
import { describeFields } from '../lib/change-text';
import type { FieldText } from '../lib/change-text';
import { components } from '../lib/components';
import { reduceDraft, startDraft } from '../lib/draft-state';

function open(source: unknown): AuthorLesson {
    const result = validateLesson(components, source);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
}

const before = open(example);

/** 첫 번째로 바뀐 항목을 화면에 보여 줄 글 */
function describeFirst(source: unknown): FieldText[] {
    const after = open(source);
    const [change] = compareLessons(before.definition, after.definition).changes;
    if (!change) throw new Error('바뀐 항목이 없습니다.');
    return describeFields(change, { before, after });
}

/** q1의 선택지만 바꾼 수업 */
function withOptions(options: readonly object[]): object {
    const nodes = example.components.map((node) =>
        node.id === 'q1' ? { ...node, props: { ...node.props, options } } : node
    );
    return { ...example, components: nodes };
}

it.each([
    [
        '선택지를 추가하면서',
        [
            { id: 'down', text: '증가한다' },
            { id: 'up', text: '감소한다' },
            { id: 'same', text: '변하지 않는다' },
        ],
    ],
    [
        '문구만',
        [
            { id: 'up', text: '감소한다' },
            { id: 'down', text: '증가한다' },
        ],
    ],
])('LEARN-AUTHOR-01 %s 맞바꿔 정답이 달라지면 정답의 변경을 알린다', (_name, options) => {
    expect(describeFirst(withOptions(options))).toContainEqual({
        name: '정답',
        before: '증가한다',
        after: '감소한다',
    });
});

it('LEARN-AUTHOR-01 정답이 그대로이면 정답의 변경을 알리지 않는다', () => {
    const options = [
        { id: 'up', text: '증가한다' },
        { id: 'down', text: '작아진다' },
    ];
    expect(describeFirst(withOptions(options)).map(({ name }) => name)).toEqual([
        '선택지 2번째 문구',
    ]);
});

it.each([
    [0, '맨 앞'],
    [5, '객관식 문제 q2 다음'],
])('LEARN-AUTHOR-01 %i번째에 추가한 컴포넌트의 위치를 알린다', (index, position) => {
    const note = { id: 'n1', type: 'basic.text', version: 1, props: { text: '글' }, bindings: {} };
    const source = { ...example, components: example.components.toSpliced(index, 0, note) };
    expect(describeFirst(source)[0]).toEqual({ name: '위치', after: position });
});

it('LEARN-AUTHOR-01 비운 목록은 없음으로 보여 준다', () => {
    const [first, ...rest] = example.assessment;
    const source = { ...example, assessment: [{ ...first, hints: [] }, ...rest] };
    expect(describeFirst(source)).toMatchObject([{ name: '힌트', after: '없음' }]);
});

it('LEARN-AUTHOR-06 거부한 이유에 문제의 위치를 함께 적는다', () => {
    const issues = [{ path: ['commands', 0, 'changes', 'min'], message: '숫자가 아닙니다.' }];
    const { messages } = reduceDraft(startDraft(before), {
        type: 'replied',
        result: { kind: 'rejected', code: 'malformedResponse', issues },
    });
    expect(messages[0]?.details).toEqual(['숫자가 아닙니다. (위치: commands.0.changes.min)']);
});

it('LEARN-CREATE-12 새 수업의 글에는 튜터 정책과 컴포넌트의 위치가 없다', () => {
    const { changes } = compareLessons(undefined, before.definition);
    const texts = changes.map((change) =>
        describeFields(change, { before: undefined, after: before })
    );
    expect(texts[0]?.map(({ name }) => name)).toEqual(['제목', '학습 목표']);
    expect(texts.flat().map(({ name }) => name)).not.toContain('위치');
    expect(texts.at(-1)).toContainEqual({ name: '정답', after: '감소한다' });
});
