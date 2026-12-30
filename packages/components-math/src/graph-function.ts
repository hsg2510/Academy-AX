import { z } from 'zod';
import { exponential } from './function-graph.js';

const bindingName = z
    .string()
    .regex(/^[a-z][a-zA-Z0-9]{0,31}$/u)
    .describe('변수를 연결할 자리의 이름. bindings에서 같은 이름에 변수를 연결한다.');
const coefficient = z.union([z.number(), bindingName], {
    error: '숫자이거나 변수를 연결할 자리의 이름이어야 합니다.',
});
const positiveCoefficient = z.union([z.number().positive(), bindingName], {
    error: '0보다 큰 수이거나 변수를 연결할 자리의 이름이어야 합니다.',
});

/** 수업에 적는 함수 하나. 계수에 숫자를 쓰면 고정한 수, 글자를 쓰면 변수를 연결할 자리의 이름이다. */
export const functionSpec = z.discriminatedUnion('family', [
    z
        .strictObject({ family: z.literal('linear'), a: coefficient, b: coefficient })
        .describe('y = ax + b'),
    z
        .strictObject({
            family: z.literal('quadratic'),
            a: coefficient,
            b: coefficient,
            c: coefficient,
        })
        .describe('y = ax² + bx + c'),
    z
        .strictObject({ family: z.literal('exponential'), base: positiveCoefficient })
        .describe('y = baseˣ'),
]);

export type FunctionSpec = z.infer<typeof functionSpec>;

/** 모든 계수가 숫자로 정해진 함수. 관찰값에 넣어 화면이 연결을 다시 풀지 않게 한다. */
export const graphFunction = z.discriminatedUnion('family', [
    z.strictObject({ family: z.literal('linear'), a: z.number(), b: z.number() }),
    z.strictObject({
        family: z.literal('quadratic'),
        a: z.number(),
        b: z.number(),
        c: z.number(),
    }),
    z.strictObject({ family: z.literal('exponential'), base: z.number() }),
]);

export type GraphFunction = z.infer<typeof graphFunction>;

/** 연결한 변수에서 읽은 값 */
type ReadCoefficient = (binding: string) => number;

/** 함수 목록에서 변수를 연결할 자리의 이름을 모은다. 여러 계수가 같은 이름을 쓰면 한 번만 넣는다. */
export function bindingsOf(specs: readonly FunctionSpec[]): readonly string[] {
    const names = specs.flatMap(({ family: _family, ...coefficients }) =>
        Object.values(coefficients).filter((value) => typeof value === 'string')
    );
    return [...new Set(names)];
}

/** 연결한 변수의 값을 넣어 계수를 모두 숫자로 정한다. */
export function resolveFunction(spec: FunctionSpec, read: ReadCoefficient): GraphFunction {
    const value = (written: number | string): number =>
        typeof written === 'number' ? written : read(written);
    switch (spec.family) {
        case 'linear': {
            return { family: 'linear', a: value(spec.a), b: value(spec.b) };
        }
        case 'quadratic': {
            return { family: 'quadratic', a: value(spec.a), b: value(spec.b), c: value(spec.c) };
        }
        case 'exponential': {
            return { family: 'exponential', base: value(spec.base) };
        }
    }
}

/** 함수값을 계산한다. 관찰값과 화면의 선이 같은 식을 쓴다. */
export function evaluate(target: GraphFunction, x: number): number {
    switch (target.family) {
        case 'linear': {
            return target.a * x + target.b;
        }
        case 'quadratic': {
            return target.a * x ** 2 + target.b * x + target.c;
        }
        case 'exponential': {
            return exponential(target.base, x);
        }
    }
}

/** 변수가 가질 수 있는 가장 작은 값과 가장 큰 값 */
export interface VariableRange {
    readonly min: number;
    readonly max: number;
}

const REACH_SEGMENTS = 60;

/**
 * 변수를 어떻게 바꿔도 세로축에 들어와야 할 y를 구한다.
 * 정해진 x에서 함수값은 계수마다 한 방향으로만 변하므로 범위의 양 끝만 조합하면 된다.
 *
 * @param rangeOf 연결할 자리의 이름으로 변수의 범위를 찾는 함수
 * @param probes 관찰할 x. 0과 함께 모두 포함하는 구간을 계산해 포물선의 꼭짓점도 넣는다.
 */
export function reachOf(
    spec: FunctionSpec,
    rangeOf: (binding: string) => VariableRange,
    probes: readonly number[]
): readonly number[] {
    const from = Math.min(0, ...probes);
    const to = Math.max(0, ...probes);
    const xs = Array.from(
        { length: REACH_SEGMENTS + 1 },
        (_, index) => from + ((to - from) * index) / REACH_SEGMENTS
    );
    const names = bindingsOf([spec]);
    return Array.from({ length: 2 ** names.length }, (_, corner) =>
        resolveFunction(spec, (name) => {
            const { min, max } = rangeOf(name);
            return Math.floor(corner / 2 ** names.indexOf(name)) % 2 === 0 ? min : max;
        })
    )
        .filter((target) => target.family !== 'exponential' || target.base > 0)
        .flatMap((target) => xs.map((x) => evaluate(target, x)));
}
