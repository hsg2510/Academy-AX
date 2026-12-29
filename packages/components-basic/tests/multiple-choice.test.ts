import { expect, it } from 'vitest';
import { basicPlugin } from '../src/index.js';

const option = (id: string) => ({ id, text: `선택지 ${id}` });
const ids = (count: number) =>
    Array.from({ length: count }, (_, index) => option(`o${String(index)}`));

it.each([
    ['1개', ids(1), false],
    ['2개', ids(2), true],
    ['10개', ids(10), true],
    ['11개', ids(11), false],
    ['중복 ID', [option('up'), option('up')], false],
])('LEARN-ENGINE-12 객관식의 선택지 규칙을 검사한다: %s', (_name, options, expected) => {
    const choice = basicPlugin.components.find(({ type }) => type === 'basic.multipleChoice');
    expect(choice?.resolve({ question: '질문', options }).ok).toBe(expected);
});
