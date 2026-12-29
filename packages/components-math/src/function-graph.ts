import { defineComponent } from '@learning/contract';
import { z } from 'zod';

/** y = base^x. 밑이 0 이하이면 실수 범위의 지수함수가 아니다. */
function exponential(base: number, x: number): number {
    if (base <= 0) throw new RangeError('지수함수의 밑은 0보다 커야 합니다.');
    return base ** x;
}

export const functionGraph = defineComponent({
    type: 'math.functionGraph',
    version: 1,
    description: '연결한 변수에 따라 달라지는 지수함수의 그래프와 관찰값',
    props: z.strictObject({
        family: z.literal('exponential'),
        /** 함수값을 관찰할 x 좌표 */
        probes: z.array(z.number().min(-10).max(10)).min(1).max(20),
    }),
    bindings: ['base'],
    derive: ({ probes }, read) => {
        const base = read('base');
        return { points: probes.map((x) => ({ x, y: exponential(base, x) })) };
    },
});
