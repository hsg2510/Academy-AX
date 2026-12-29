import { expect, it } from 'vitest';
import { normalizeVariable } from '../src/index.js';
import type { NumberVariable } from '../src/index.js';

const variable = (min: number, max: number, step: number): NumberVariable => ({
    id: 'value',
    type: 'number',
    initial: min,
    min,
    max,
    step,
});

it.each([
    // 최솟값, 최댓값, 간격을 정수로 적고 scale로 나눠 기대값의 부동소수점 오차를 피한다.
    { min: 12, max: 50, step: 1, scale: 10 },
    { min: -1000, max: 1000, step: 1, scale: 10 },
    { min: 0, max: 100, step: 25, scale: 100 },
    { min: 1_000_000_000_000_000, max: 1_000_000_000_000_050, step: 1, scale: 1 },
    { min: 0, max: 50, step: 1, scale: 10_000_000_000 },
])(
    'LEARN-ENGINE-03 간격 위의 모든 값을 오차 없이 받는다: $min–$max / $scale',
    ({ min, max, step, scale }) => {
        const target = variable(min / scale, max / scale, step / scale);
        for (let value = min; value <= max; value += step) {
            expect(normalizeVariable(target, value / scale)).toEqual({
                ok: true,
                value: value / scale,
            });
        }
    }
);

it('LEARN-ENGINE-03 음의 0을 0으로 바꾼다', () => {
    expect(normalizeVariable(variable(-1, 1, 1), -0)).toEqual({ ok: true, value: 0 });
});

it.each([
    [0.5, 'offStep'],
    [-2, 'outOfRange'],
    [1.5, 'outOfRange'],
    [Number.NEGATIVE_INFINITY, 'notFinite'],
])('LEARN-ENGINE-03 허용하지 않는 값을 구분한다: %s', (value, error) => {
    expect(normalizeVariable(variable(-1, 1, 1), value)).toEqual({ ok: false, error });
});
