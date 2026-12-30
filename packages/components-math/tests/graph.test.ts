import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { exponential } from '../src/function-graph.js';
import { FunctionPlot } from '../src/react/function-plot.js';
import { placeFormulas } from '../src/react/formula-layout.js';
import { layoutGraph } from '../src/react/graph-layout.js';
import type { GraphInput, GraphLine, GraphPoint } from '../src/react/graph-layout.js';
import { numberText, tickText } from '../src/react/number-text.js';

interface Exponential {
    readonly points: readonly GraphPoint[];
    readonly base: number;
    readonly maxBase: number;
}

/** 선이 하나인 그래프의 배치 */
function layoutSingle(input: GraphInput) {
    const layout = layoutGraph(input);
    const [line] = layout.lines;
    if (!line) throw new Error('선이 없다');
    const formulaAt = (width: number) => {
        const [place] = placeFormulas(layout, [{ width, fontSize: 20 }]);
        if (!place) throw new Error('함수식이 없다');
        return place.position;
    };
    return { ...layout, ...line, formulaAt };
}

/** 지수함수 화면이 넘기는 것과 같은 입력 */
function exponentialGraph({ points, base, maxBase }: Exponential) {
    return layoutSingle({
        lines: [{ points, evaluate: (x) => exponential(base, x) }],
        reach: [1, ...points.map(({ x }) => exponential(maxBase, x))],
    });
}

it.each([
    [9, '9'],
    [0.5, '0.5'],
    [1 / 3, '약 0.333'],
    [1.1 ** 2, '1.21'],
    [4 ** -10, '약 0.000000954'],
    [1.234_56, '약 1.235'],
])('LEARN-PREVIEW-16 관찰값 %d을(를) ‘%s’로 표시한다', (value, text) => {
    expect(numberText(value)).toBe(text);
});

it.each([1.2, 2, 4])(
    'LEARN-PREVIEW-17 밑이 %d일 때 곡선이 관찰점을 지나고 관찰점은 그림 안에 있다',
    (base) => {
        const points = [-1, 2].map((x) => ({ x, y: exponential(base, x) }));
        const { curve, dots, frame } = exponentialGraph({ points, base, maxBase: 4 });
        expect(dots).toHaveLength(2);
        for (const dot of dots) {
            expect(curve).toContainEqual({ left: dot.left, top: dot.top });
            expect(dot.left).toBeGreaterThan(frame.left);
            expect(dot.left).toBeLessThan(frame.right);
            expect(dot.top).toBeGreaterThan(frame.top);
            expect(dot.top).toBeLessThan(frame.bottom);
        }
    }
);

it.each([2, -2])('LEARN-PREVIEW-24 관찰할 x가 %d이면 밑을 바꿔도 세로축이 그대로다', (x) => {
    const [before, after] = [2, 3].map((base) =>
        exponentialGraph({ points: [{ x, y: exponential(base, x) }], base, maxBase: 4 })
    );
    expect(after!.yTicks).toEqual(before!.yTicks);
    expect(after!.dots).not.toEqual(before!.dots);
});

it.each([2, -2])('LEARN-PREVIEW-26 관찰할 x가 %d이어도 두 축은 눈금 0에서 만난다', (x) => {
    const { origin, xTicks, yTicks } = exponentialGraph({
        points: [{ x, y: exponential(2, x) }],
        base: 2,
        maxBase: 4,
    });
    expect(xTicks).toContainEqual({ value: 0, at: origin.left });
    expect(yTicks).toContainEqual({ value: 0, at: origin.top });
});

it.each([
    ['위로 나가는 곡선', 4, [-1, 2]],
    ['오른쪽 끝까지 보이는 곡선', 1.2, [-1, 2]],
    ['세로축 가까이에서 위로 나가는 곡선', 4, [-2]],
    ['수평인 곡선', 1, [2]],
    ['왼쪽으로 갈수록 높은 곡선', 0.5, [-3, 2]],
])('LEARN-PREVIEW-26 %s의 꼭대기 위에 함수식을 놓는다', (_, base, xs) => {
    const width = 80;
    const points = xs.map((x) => ({ x, y: exponential(base, x) }));
    const layout = exponentialGraph({ points, base, maxBase: 4 });
    const { curve, frame, origin, peak } = layout;
    const visible = curve.filter(({ top }) => top >= frame.top).map(({ top }) => top);
    expect(peak.top).toBeGreaterThanOrEqual(frame.top - 0.001);
    expect(peak.top).toBeLessThanOrEqual(Math.min(...visible) + 0.001);

    const label = layout.formulaAt(width);
    expect(label.top).toBeLessThan(peak.top);
    expect(label.left - width / 2).toBeGreaterThanOrEqual(0);
    expect(label.left + width / 2).toBeLessThanOrEqual(layout.size.width);
    const overAxis = Math.abs(label.left - origin.left) < width / 2;
    expect(overAxis).toBe(false);
});

it('LEARN-PREVIEW-24 세로축의 큰 수를 짧게 적는다', () => {
    const points = [{ x: 10, y: 1024 }];
    const { yTicks } = exponentialGraph({ points, base: 2, maxBase: 4 });
    expect(yTicks.map(({ value }) => tickText(value))).toEqual([
        '0',
        '20만',
        '40만',
        '60만',
        '80만',
        '100만',
    ]);
});

it('LEARN-PREVIEW-17 관찰점이 하나이고 x가 0이어도 축을 만든다', () => {
    const { dots, xTicks, yTicks } = exponentialGraph({
        points: [{ x: 0, y: 1 }],
        base: 2,
        maxBase: 4,
    });
    expect(xTicks.length).toBeGreaterThan(1);
    expect(yTicks.length).toBeGreaterThan(1);
    expect(Number.isFinite(dots[0]!.top)).toBe(true);
});

/** 이름, 함수, 관찰할 x, 가장 높은 곳의 x */
const FUNCTIONS: readonly [string, GraphLine['evaluate'], number[], number][] = [
    ['2x + 1', (x) => 2 * x + 1, [-1, 2], 2.3],
    ['-x + 1', (x) => -x + 1, [-1, 2], -1.3],
    ['-2', () => -2, [1], 2],
    ['-(x - 2)² + 3', (x) => -((x - 2) ** 2) + 3, [0, 2], 2],
    ['x² - 2', (x) => x ** 2 - 2, [0, 2], Math.sqrt(4.4)],
    ['log₂x', (x) => Math.log2(x), [0.5, 4], 2 ** 2.3],
];

function observe(evaluate: GraphLine['evaluate'], xs: readonly number[]): GraphInput {
    return { lines: [{ points: xs.map((x) => ({ x, y: evaluate(x) })), evaluate }], reach: [] };
}

it.each(FUNCTIONS)(
    'LEARN-PREVIEW-27 y = %s의 관찰점과 축이 그림 안에 있고 꼭대기를 찾는다',
    (_, evaluate, xs, peakX) => {
        const { dots, frame, origin, peak, xTicks, yTicks } = layoutSingle(observe(evaluate, xs));
        for (const { left, top } of [...dots, origin, peak]) {
            expect(left).toBeGreaterThanOrEqual(frame.left);
            expect(left).toBeLessThanOrEqual(frame.right);
            expect(top).toBeGreaterThanOrEqual(frame.top);
            expect(top).toBeLessThanOrEqual(frame.bottom);
        }
        const unit = xTicks[1]!.at - xTicks[0]!.at;
        expect((peak.left - origin.left) / unit).toBeCloseTo(peakX, 6);
        expect(xTicks).toContainEqual({ value: 0, at: origin.left });
        expect(yTicks).toContainEqual({ value: 0, at: origin.top });
    }
);

it.each<(typeof FUNCTIONS)[number]>([
    ...FUNCTIONS,
    ['0', () => 0, [1], 2],
    ['-0.2', () => -0.2, [1, 3], 4],
])(
    'LEARN-PREVIEW-27 y = %s의 함수식은 꼭대기 위에 있고 축 이름과 겹치지 않는다',
    (_, evaluate, xs) => {
        const width = 90;
        const layout = layoutSingle(observe(evaluate, xs));
        const { frame, origin, peak } = layout;
        const { left, top } = layout.formulaAt(width);
        expect(top).toBeLessThan(peak.top);
        expect(left - width / 2).toBeGreaterThanOrEqual(0);
        expect(left + width / 2).toBeLessThanOrEqual(layout.size.width);
        expect(Math.abs(left - origin.left)).toBeGreaterThan(width / 2);
        // 가로축 이름은 축의 오른쪽 끝 바깥에 있다.
        const sameHeight = top > origin.top - 15 && top < origin.top + 26;
        if (sameHeight) expect(left + width / 2).toBeLessThanOrEqual(frame.right);
    }
);

it.each(FUNCTIONS)(
    'LEARN-PREVIEW-27 y = %s의 그래프에 x축, y축, 함수식이 있다',
    (text, evaluate, xs) => {
        const html = renderToStaticMarkup(
            createElement(FunctionPlot, {
                label: '시험용 그래프',
                lines: observe(evaluate, xs).lines.map((line) => ({
                    ...line,
                    formula: { right: [{ text }], spoken: `y는 ${text}` },
                })),
                reach: [],
            })
        );
        expect(html).toMatch(/class="learning-axis".*>x<\/text>.*>y<\/text>/u);
        expect(html).toMatch(/class="learning-formula".*>y<\/tspan> = /u);
        expect(html).toContain(`>${text}</tspan>`);
    }
);
