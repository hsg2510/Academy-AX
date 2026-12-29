import { expect, it } from 'vitest';
import { mathPlugin } from '../src/index.js';

const resolve = (probes: readonly number[]) =>
    mathPlugin.components[0]?.resolve({ family: 'exponential', probes });

it.each([
    ['0개', [], false],
    ['양 끝값', [-10, 10], true],
    ['-10보다 작은 값', [-10.1], false],
    ['10보다 큰 값', [10.1], false],
    ['20개', Array.from({ length: 20 }, () => 1), true],
    ['21개', Array.from({ length: 21 }, () => 1), false],
])('LEARN-ENGINE-12 그래프에서 관찰할 x의 규칙을 검사한다: %s', (_name, probes, expected) => {
    expect(resolve(probes)?.ok).toBe(expected);
});

it.each([
    [0.5, true],
    [0, false],
    [-2, false],
])('LEARN-ENGINE-21 밑이 0보다 클 때만 지수함수를 계산한다: %s', (base, expected) => {
    const graph = resolve([2]);
    expect(graph?.ok === true && graph.value.derive?.(() => base).ok).toBe(expected);
});
