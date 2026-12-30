import { defineComponent } from '@learning/contract';
import { z } from 'zod';

/**
 * y = base^x. 밑이 0 이하이면 실수 범위의 지수함수가 아니다.
 * 관찰값과 화면의 곡선이 같은 식을 쓰도록 패키지 안에서만 공유한다.
 */
export function exponential(base: number, x: number): number {
    if (base <= 0) throw new RangeError('지수함수의 밑은 0보다 커야 합니다.');
    return base ** x;
}

export const functionGraphProps = z.strictObject({
    family: z.literal('exponential'),
    probes: z
        .array(z.number().min(-10).max(10))
        .min(1)
        .max(20)
        .describe('함수값을 관찰할 x 좌표. 그래프와 표에 이 값만 표시한다.'),
});

export const functionGraph = defineComponent({
    type: 'math.functionGraph',
    version: 1,
    description: '연결한 변수에 따라 달라지는 지수함수의 그래프와 관찰값',
    props: functionGraphProps,
    bindings: ['base'],
    screen: ({ probes }) => ({ values: [{ name: 'x', numbers: probes }] }),
    derive: ({ probes }, read) => {
        const base = read('base');
        return { points: probes.map((x) => ({ x, y: exponential(base, x) })) };
    },
});
