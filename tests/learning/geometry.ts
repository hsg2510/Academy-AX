import { CONTRACT_VERSION, defineComponent } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';
import { z } from 'zod';

export const squareProps = z.strictObject({ label: z.string() });
export const geometry: LearningPlugin = {
    id: 'geometry',
    contractVersion: CONTRACT_VERSION,
    components: [
        defineComponent({
            type: 'geometry.square',
            version: 1,
            description: '정사각형의 넓이를 구하는 문제',
            props: squareProps,
            bindings: ['side'],
            derive: (_props, read) => ({ area: read('side') ** 2 }),
            question: {
                answer: () => z.strictObject({ area: z.number() }),
                key: () => z.strictObject({ area: z.number() }),
                grade: (_props, answer, key) => ({
                    verdict: answer.area === key.area ? 'correct' : 'incorrect',
                }),
                example: { props: { label: '한 변이 2일 때 넓이는?' }, key: { area: 4 } },
            },
        }),
    ],
};

/** 슬라이더로 한 변을 바꾸며 넓이를 구하는 수업 */
export const squareLesson = {
    schemaVersion: 2,
    id: 'square-01',
    title: '정사각형의 넓이',
    objective: '한 변의 길이와 넓이의 관계를 설명한다.',
    variables: [{ id: 'length', type: 'number', initial: 3, min: 1, max: 10, step: 1 }],
    components: [
        {
            id: 'square',
            type: 'geometry.square',
            version: 1,
            props: { label: '한 변이 4일 때 넓이는?' },
            bindings: { side: 'length' },
        },
        {
            id: 'control',
            type: 'basic.slider',
            version: 1,
            props: { label: '한 변' },
            bindings: { value: 'length' },
        },
    ],
    assessment: [
        { componentId: 'square', key: { area: 16 }, hints: [], explanation: '4 × 4 = 16' },
    ],
    tutorPolicy: { strategy: 'socratic', allowDirectAnswer: false },
};
