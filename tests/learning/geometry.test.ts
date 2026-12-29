import { CONTRACT_VERSION, createRegistry, defineComponent } from '@learning/contract';
import type { LearningPlugin } from '@learning/contract';
import { gradeAnswer } from '@learning/runtime';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { start, valid } from './fixture.js';

const geometry: LearningPlugin = {
    id: 'geometry',
    contractVersion: CONTRACT_VERSION,
    components: [
        defineComponent({
            type: 'geometry.square',
            version: 1,
            description: '정사각형의 넓이를 구하는 문제',
            props: z.strictObject({ label: z.string() }),
            bindings: ['side'],
            derive: (_props, read) => ({ area: read('side') ** 2 }),
            question: {
                answer: () => z.strictObject({ area: z.number() }),
                key: () => z.strictObject({ area: z.number() }),
                grade: (_props, answer, key) => ({
                    verdict: answer.area === key.area ? 'correct' : 'incorrect',
                }),
            },
        }),
    ],
};

it('LEARN-ENGINE-19 새 교과 플러그인을 등록만으로 실행하고 채점한다', () => {
    const lesson = valid(
        {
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
            ],
            assessment: [
                { componentId: 'square', key: { area: 16 }, hints: [], explanation: '4 × 4 = 16' },
            ],
            tutorPolicy: { strategy: 'socratic', allowDirectAnswer: false },
        },
        createRegistry([geometry])
    );
    const runtime = start(lesson);
    expect(runtime.snapshot().observations).toEqual({ square: { area: 9 } });
    runtime.dispatch({ type: 'setVariable', variableId: 'length', value: 4 });
    expect(runtime.snapshot().observations).toEqual({ square: { area: 16 } });
    expect(gradeAnswer(lesson, 'square', { area: 16 })).toEqual({
        ok: true,
        value: { verdict: 'correct' },
    });
});
