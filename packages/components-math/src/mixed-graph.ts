import { defineComponent } from '@learning/contract';
import { z } from 'zod';
import { functionGraph } from './function-graph.js';
import { bindingsOf, evaluate, functionSpec, resolveFunction } from './graph-function.js';
import type { FunctionSpec } from './graph-function.js';

export const mixedGraphProps = z.strictObject({
    /** 함께 그릴 함수. 서로 구분되는 색이 네 가지라서 네 개까지 받는다. */
    functions: z.array(functionSpec).min(1).max(4),
    probes: z
        .array(z.number().min(-10).max(10))
        .min(1)
        .max(5)
        .describe('모든 함수의 값을 관찰할 x 좌표. 그래프와 표에 이 값만 표시한다.'),
});

/** 함수 목록에 적은 이름마다 변수를 하나씩 연결한다. 컴포넌트 정의와 화면이 함께 쓴다. */
export function mixedGraphBindings({
    functions,
}: {
    readonly functions: readonly FunctionSpec[];
}): readonly string[] {
    return bindingsOf(functions);
}

export const mixedGraph = defineComponent({
    type: functionGraph.type,
    version: 2,
    description:
        '일차함수, 이차함수, 지수함수를 최대 네 개까지 한 좌표평면에 그린 그래프와 관찰값. 계수마다 고정한 수를 쓰거나 변수를 연결한다.',
    props: mixedGraphProps,
    bindings: mixedGraphBindings,
    screen: ({ probes }) => ({ values: [{ name: 'x', numbers: probes }] }),
    derive: ({ functions, probes }, read) => ({
        functions: functions.map((spec) => {
            const target = resolveFunction(spec, read);
            return {
                function: target,
                points: probes.map((x) => ({ x, y: evaluate(target, x) })),
            };
        }),
    }),
});
