import type { Generation, GenerationPort, LessonContent } from '@learning/authoring';

type Responses = Readonly<Record<string, Generation>>;

const OPTIONS = [
    { id: 'up', text: '증가한다' },
    { id: 'down', text: '감소한다' },
];

const NEW_LESSON: LessonContent = {
    title: '밑이 커지면 그래프는 어떻게 달라질까?',
    objective: 'x가 양수일 때 밑의 변화가 함수값에 미치는 영향을 설명한다.',
    variables: [{ id: 'base', type: 'number', initial: 2, min: 1.5, max: 4, step: 0.1 }],
    components: [
        {
            id: 'intro',
            type: 'basic.text',
            version: 1,
            props: { text: '아래 슬라이더로 밑을 바꾸면서 x가 2일 때의 y를 살펴보세요.' },
            bindings: {},
        },
        {
            id: 'plot',
            type: 'math.functionGraph',
            version: 1,
            props: { family: 'exponential', probes: [-1, 2] },
            bindings: { base: 'base' },
        },
        {
            id: 'control',
            type: 'basic.slider',
            version: 1,
            props: { label: '밑' },
            bindings: { value: 'base' },
        },
        {
            id: 'q1',
            type: 'basic.multipleChoice',
            version: 1,
            props: { question: 'x > 0에서 밑이 커지면 함수값은?', options: OPTIONS },
            bindings: {},
        },
    ],
    assessment: [
        {
            componentId: 'q1',
            key: { correctOptionId: 'up' },
            hints: ['x가 2일 때 밑을 바꾸기 전과 후의 y를 비교해 보세요.'],
            explanation: '지수가 양수이면 양의 밑이 커질수록 함수값도 커집니다.',
        },
    ],
};

/** 새 수업을 만드는 요청과 응답 */
const CREATE_RESPONSES: Responses = {
    '지수함수의 밑을 바꿔 그래프를 관찰하는 객관식 문제를 만들어줘': {
        kind: 'create',
        lesson: NEW_LESSON,
    },
    '수업 하나 만들어줘': {
        kind: 'question',
        text: '어떤 내용의 수업을 만들까요? ‘지수함수의 밑을 바꿔 그래프를 관찰하는 객관식 문제를 만들어줘’처럼 적어 주세요.',
    },
};

/** 위에서 만든 새 수업을 고치는 요청과 응답. 새 수업의 ID는 매번 다르다. */
const CREATED_RESPONSES: Responses = {
    '범위를 1.2~5로 바꾸고 x가 음수인 문제를 하나 더 추가해줘': {
        kind: 'edit',
        commands: [
            { type: 'updateVariable', variableId: 'base', changes: { min: 1.2, max: 5 } },
            {
                type: 'addComponent',
                after: 'q1',
                component: {
                    id: 'q2',
                    type: 'basic.multipleChoice',
                    version: 1,
                    props: { question: 'x < 0에서 밑이 커지면 함수값은?', options: OPTIONS },
                    bindings: {},
                },
                assessment: {
                    key: { correctOptionId: 'down' },
                    hints: ['x가 -1일 때 밑을 바꾸기 전과 후의 y를 비교해 보세요.'],
                    explanation: '지수가 음수이면 양의 밑이 커질수록 함수값은 작아집니다.',
                },
            },
        ],
    },
};

/** 저장소의 수업별로 정해 둔 요청과 응답. 모델의 키가 없는 환경과 화면 테스트에서 쓴다. */
const RESPONSES: Readonly<Record<string, Responses>> = {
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
        '안내문에서 밑을 a라고 불러줘': {
            kind: 'edit',
            commands: [
                {
                    type: 'updateComponent',
                    componentId: 'intro',
                    changes: {
                        props: { text: 'a를 키워 보세요. x가 2일 때 y는 어떻게 달라지나요?' },
                    },
                },
            ],
        },
        '그래프에서 x가 2인 점을 빼줘': {
            kind: 'edit',
            commands: [
                {
                    type: 'updateComponent',
                    componentId: 'plot',
                    changes: { props: { probes: [-1] } },
                },
            ],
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

function responsesTo(lessonId: string | null): [string, Generation][] {
    if (lessonId === null) return Object.entries(CREATE_RESPONSES);
    return Object.entries(RESPONSES[lessonId] ?? CREATED_RESPONSES);
}

/**
 * 채팅에 보여 줄 예시 요청. 고정 응답 생성기는 이 요청에만 답한다.
 *
 * @param lessonId 고칠 수업의 ID. 새 수업을 만들 때는 null
 */
export function listRequests(lessonId: string | null): readonly string[] {
    return responsesTo(lessonId).map(([request]) => request);
}

/** 정해 둔 문장과 같은 요청에만 답하는 생성기 */
export const scriptedGeneration: GenerationPort = {
    generate: ({ text, lesson }) => {
        const found = responsesTo(lesson?.id ?? null).find(([request]) => request === text);
        return Promise.resolve(found?.[1] ?? UNKNOWN);
    },
};
