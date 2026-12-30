import type { Generation, GenerationPort } from '@learning/authoring';

/** 수업별로 정해 둔 요청과 응답. 모델의 키가 없는 환경과 화면 테스트에서 쓴다. */
const RESPONSES: Readonly<Record<string, Readonly<Record<string, Generation>>>> = {
    'exponential-01': {
        '슬라이더 최댓값을 5로 바꾸고 문제를 하나 추가해줘': {
            kind: 'edit',
            commands: [
                { type: 'updateVariable', variableId: 'base', changes: { max: 5 } },
                {
                    type: 'addComponent',
                    after: 'q2',
                    component: {
                        id: 'q3',
                        type: 'basic.multipleChoice',
                        version: 1,
                        props: {
                            question: 'x = 0에서 밑이 커지면 함수값은?',
                            options: [
                                { id: 'up', text: '증가한다' },
                                { id: 'down', text: '감소한다' },
                                { id: 'same', text: '변하지 않는다' },
                            ],
                        },
                        bindings: {},
                    },
                    assessment: {
                        key: { correctOptionId: 'same' },
                        hints: ['밑을 바꾸면서 그래프가 y축과 만나는 점을 살펴보세요.'],
                        explanation:
                            '0이 아닌 수의 0제곱은 1입니다. 밑이 커져도 x가 0일 때의 함수값은 1입니다.',
                    },
                },
            ],
        },
        '첫 번째 문제를 삭제해줘': {
            kind: 'edit',
            commands: [{ type: 'removeComponent', componentId: 'q1' }],
        },
        '밑의 최솟값을 0으로 바꿔줘': {
            kind: 'edit',
            commands: [{ type: 'updateVariable', variableId: 'base', changes: { min: 0 } }],
        },
        '문제를 더 쉽게 바꿔줘': {
            kind: 'question',
            text: '어느 문제를 바꿀까요? 문제의 순서와 바꿀 내용을 함께 적어 주세요.',
        },
    },
    'mixed-functions-01': {
        '지수함수의 밑을 3까지 올릴 수 있게 해줘': {
            kind: 'edit',
            commands: [{ type: 'updateVariable', variableId: 'growth-base', changes: { max: 3 } }],
        },
    },
};

const UNKNOWN: Generation = {
    kind: 'question',
    text: '지금은 정해 둔 요청에만 답할 수 있습니다. 아래의 예시 요청을 골라 주세요.',
};

function responsesOf(lessonId: string): [string, Generation][] {
    return Object.entries(RESPONSES[lessonId] ?? {});
}

/** 이 수업의 예시 요청. 고정 응답 생성기는 이 요청에만 답한다. */
export function listRequests(lessonId: string): readonly string[] {
    return responsesOf(lessonId).map(([request]) => request);
}

/** 정해 둔 문장과 같은 요청에만 답하는 생성기 */
export const scriptedGeneration: GenerationPort = {
    generate: ({ text, lesson }) => {
        const found = responsesOf(lesson.id).find(([request]) => request === text);
        return Promise.resolve(found?.[1] ?? UNKNOWN);
    },
};
