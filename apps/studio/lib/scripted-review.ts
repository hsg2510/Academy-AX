import type { Review, ReviewPort } from '@learning/authoring';

type Finding = Omit<Review['findings'][number], 'sentenceId'>;

/** 문장 하나에 정해 둔 검토 결과 */
interface Judged {
    /** 살펴보라고 한 x의 값 */
    readonly x?: readonly number[];
    /** 바꾸라고 한 조작 장치의 이름 */
    readonly control?: string;
    readonly finding?: Finding;
}

/** 예시 요청으로 만들 수 있는 수업의 안내문과 힌트. 여기에 없는 문장은 검토하지 않는다. */
const JUDGED: Readonly<Record<string, Judged>> = {
    '아래 슬라이더로 밑을 바꿔 보세요. x가 2일 때와 -1일 때 y는 각각 어떻게 달라지나요?': {
        x: [2, -1],
        control: '밑',
    },
    '아래 슬라이더로 밑을 바꾸면서 x가 2일 때의 y를 살펴보세요.': { x: [2], control: '밑' },
    'x가 2일 때 밑을 바꾸기 전과 후의 y를 비교해 보세요.': { x: [2], control: '밑' },
    'x가 -1일 때 밑을 바꾸기 전과 후의 y를 비교해 보세요.': { x: [-1], control: '밑' },
    '밑을 바꾸면서 그래프가 y축과 만나는 점을 살펴보세요.': { control: '밑' },
    'a를 키워 보세요. x가 2일 때 y는 어떻게 달라지나요?': {
        x: [2],
        control: 'a',
        finding: {
            rule: 'displayedName',
            reason: '학생은 무엇이 a인지 알 수 없습니다. 화면에는 ‘밑’이라고 적혀 있습니다.',
            suggestion: '밑을 키워 보세요. x가 2일 때 y는 어떻게 달라지나요?',
        },
    },
};

/** 정해 둔 문장만 검토하는 검토기. 모델의 키가 없는 환경과 화면 테스트에서 쓴다. */
export const scriptedReview: ReviewPort = {
    review: ({ sentences }) => {
        const judged = sentences.flatMap(({ id, text }) => {
            const found = JUDGED[text];
            return found ? [{ sentenceId: id, ...found }] : [];
        });
        const reply: Review = {
            findings: judged.flatMap(({ sentenceId, finding }) =>
                finding ? [{ sentenceId, ...finding }] : []
            ),
            mentions: judged.flatMap(({ sentenceId, x = [], control }) => [
                ...(control === undefined
                    ? []
                    : [{ sentenceId, kind: 'control' as const, name: control, value: null }]),
                ...x.map((value) => ({ sentenceId, kind: 'observed' as const, name: 'x', value })),
            ]),
        };
        return Promise.resolve(reply);
    },
};
