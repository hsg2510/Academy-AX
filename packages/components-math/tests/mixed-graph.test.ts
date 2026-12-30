import { expect, it } from 'vitest';
import lesson from '../../../contents/mixed-functions-01.json' with { type: 'json' };
import { evaluate, reachOf, resolveFunction } from '../src/graph-function.js';
import type { FunctionSpec, GraphFunction, VariableRange } from '../src/graph-function.js';
import { mixedGraphProps } from '../src/mixed-graph.js';
import {
    axisNameBoxes,
    formulaBox,
    formulaWidth,
    isNearest,
    overlaps,
    placeFormulas,
} from '../src/react/formula-layout.js';
import { formulaOf } from '../src/react/formula.js';
import { layoutGraph } from '../src/react/graph-layout.js';

const SUPERSCRIPT: Readonly<Record<string, string>> = { '2': '²', x: 'ˣ' };

function written(target: GraphFunction): string {
    const parts = formulaOf(target).right.map(({ text, style }) =>
        style === 'exponent' ? (SUPERSCRIPT[text] ?? '?') : text
    );
    return `y = ${parts.join('')}`;
}

const linear = (a: number, b: number): GraphFunction => ({ family: 'linear', a, b });
const quadratic = (a: number, b: number, c: number): GraphFunction => ({
    family: 'quadratic',
    a,
    b,
    c,
});
const exponential = (base: number): GraphFunction => ({ family: 'exponential', base });

it.each([
    [linear(1, 1), 'y = x + 1', 'y는 x 더하기 1'],
    [linear(-1, -2), 'y = -x - 2', 'y는 마이너스 x 빼기 2'],
    [linear(0, 3), 'y = 3', 'y는 3'],
    [linear(0, 0), 'y = 0', 'y는 0'],
    [linear(0.5, 0), 'y = 0.5x', 'y는 0.5x'],
    [quadratic(1, 0, 0), 'y = x²', 'y는 x의 제곱'],
    [quadratic(-2, 1, -3), 'y = -2x² + x - 3', 'y는 마이너스 2 곱하기 x의 제곱 더하기 x 빼기 3'],
    [quadratic(0, -1.5, 2), 'y = -1.5x + 2', 'y는 마이너스 1.5x 더하기 2'],
    [exponential(2), 'y = 2ˣ', 'y는 2의 x제곱'],
    [exponential(0.5), 'y = 0.5ˣ', 'y는 0.5의 x제곱'],
])('LEARN-GRAPH-03 LEARN-GRAPH-11 %j의 함수식은 ‘%s’다', (target, text, spoken) => {
    expect(written(target)).toBe(text);
    expect(formulaOf(target).spoken).toBe(spoken);
});

const RANGES: Readonly<Record<string, VariableRange>> = {
    slope: { min: -2, max: 2 },
    factor: { min: -1, max: 2 },
    base: { min: 0.5, max: 3 },
};
const rangeOf = (name: string): VariableRange => RANGES[name] ?? { min: 0, max: 0 };
const MOVING: readonly FunctionSpec[] = [
    { family: 'linear', a: 'slope', b: 1 },
    { family: 'quadratic', a: 'factor', b: -2, c: 0 },
    { family: 'exponential', base: 'base' },
];
const PROBES = [-2, 1, 3];

function layoutOf(
    specs: readonly FunctionSpec[],
    read: (name: string) => number,
    probes: readonly number[] = PROBES,
    ranges: (name: string) => VariableRange = rangeOf
) {
    return layoutGraph({
        lines: specs.map((spec) => {
            const target = resolveFunction(spec, read);
            return {
                points: probes.map((x) => ({ x, y: evaluate(target, x) })),
                evaluate: (x: number) => evaluate(target, x),
            };
        }),
        reach: specs.flatMap((spec) => reachOf(spec, ranges, probes)),
    });
}

const levels = [0, 0.5, 1];
const combinations = levels.flatMap((slope) =>
    levels.flatMap((factor) => levels.map((base) => ({ slope, factor, base })))
);

it('LEARN-GRAPH-07 변수 27개 조합에서 축은 그대로이고 선과 관찰점이 그림 안에 있다', () => {
    const layouts = combinations.map((combination) => {
        const level = new Map(Object.entries(combination));
        return layoutOf(MOVING, (name) => {
            const { min, max } = rangeOf(name);
            return min + (max - min) * (level.get(name) ?? 0);
        });
    });
    expect(layouts).toHaveLength(27);
    for (const { frame, xTicks, yTicks, lines } of layouts) {
        expect(xTicks).toEqual(layouts[0]!.xTicks);
        expect(yTicks).toEqual(layouts[0]!.yTicks);
        for (const { curve, dots } of lines) {
            const [from, , to] = dots;
            const observed = curve.filter(({ left }) => left >= from!.left && left <= to!.left);
            for (const { top } of [...dots, ...observed]) {
                expect(top).toBeGreaterThanOrEqual(frame.top);
                expect(top).toBeLessThanOrEqual(frame.bottom);
            }
        }
    }
});

it('LEARN-GRAPH-07 관찰할 x 사이에 있는 포물선의 꼭짓점도 그림 안에 있다', () => {
    const { frame, lines } = layoutOf([{ family: 'quadratic', a: 1, b: 0, c: -4 }], () => 0);
    const lowest = Math.max(...lines[0]!.curve.map(({ top }) => top));
    expect(lowest).toBeLessThan(frame.bottom);
});

it('LEARN-GRAPH-07 밑의 범위에 0 이하가 있어도 그릴 수 있는 밑으로 축을 정한다', () => {
    const reach = reachOf(
        { family: 'exponential', base: 'b' },
        () => ({ min: 0, max: 2 }),
        [-1, 1]
    );
    expect(Math.max(...reach)).toBe(2);
    expect(Math.min(...reach)).toBe(0.5);
});

const LONG = quadratic(-2.5, -1.5, -3.5);

it.each<[string, readonly GraphFunction[]]>([
    ['같은 선 네 개', Array.from({ length: 4 }, () => quadratic(1, 0, 0))],
    ['일차·이차·지수', [linear(1, 1), quadratic(1, 0, 0), exponential(2)]],
    ['긴 함수식 네 개', [LONG, LONG, LONG, LONG]],
    ['축과 가까운 선 네 개', [linear(0, 0), linear(0.5, 0), quadratic(-1, 0, 0), exponential(0.5)]],
])('LEARN-GRAPH-08 함수식이 겹치지 않고 그림 안에 있다: %s', (_name, targets) => {
    for (const probes of [[1, 2, 3], PROBES, [-3, -1], [0]]) {
        const layout = layoutOf(targets, () => 0, probes);
        const sizes = targets.map((target) => ({
            width: formulaWidth(formulaOf(target), 17),
            fontSize: 17,
        }));
        const boxes = placeFormulas(layout, sizes).map(({ position }, index) =>
            formulaBox(position, sizes[index]!)
        );
        expect(boxes).toHaveLength(targets.length);
        for (const [index, box] of boxes.entries()) {
            expect(box.left).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(layout.size.width);
            expect(box.top).toBeGreaterThanOrEqual(0);
            expect(box.bottom).toBeLessThanOrEqual(layout.size.height);
            const others = [...axisNameBoxes(layout), ...boxes.slice(index + 1)];
            for (const other of others) expect(overlaps(box, other)).toBe(false);
        }
    }
});

it('LEARN-GRAPH-08 슬라이더의 모든 조합에서 함수식이 자기 선에 가장 가깝거나 꼭대기와 이어진다', () => {
    const { props, bindings } = lesson.components[1]!;
    const specs = mixedGraphProps.parse(props).functions;
    const variable = (name: string) => {
        const id = new Map(Object.entries(bindings)).get(name);
        return lesson.variables.find((candidate) => candidate.id === id)!;
    };
    const values = (name: string): number[] => {
        const { min, max, step } = variable(name);
        const count = Math.round((max - min) / step) + 1;
        return Array.from({ length: count }, (_, index) => Number((min + index * step).toFixed(2)));
    };
    const settings = values('slope').flatMap((slope) =>
        values('factor').flatMap((factor) =>
            values('base').map((base) => ({ slope, factor, base }))
        )
    );
    expect(settings).toHaveLength(5 * 4 * 11);

    const misleading = settings.flatMap((setting) => {
        const read = (name: string): number => new Map(Object.entries(setting)).get(name)!;
        const layout = layoutOf(specs, read, [1, 2, 3], variable);
        const formulas = specs.map((spec) => formulaOf(resolveFunction(spec, read)));
        const sizes = formulas.map((formula) => ({
            width: formulaWidth(formula, 17),
            fontSize: 17,
        }));
        return placeFormulas(layout, sizes).flatMap(({ position, leader }, index) => {
            const box = formulaBox(position, sizes[index]!);
            const line = layout.lines[index]!;
            const paired = leader ? leader[1] === line.peak : isNearest(layout, line, box);
            return paired ? [] : [{ ...setting, formula: formulas[index]!.spoken }];
        });
    });
    expect(misleading).toEqual([]);
});
