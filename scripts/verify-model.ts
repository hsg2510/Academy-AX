import { compareLessons, createAuthoring } from '@learning/authoring';
import type { EditOutcome, EditRejection, ItemChange } from '@learning/authoring';
import { validateLesson } from '@learning/contract';
import type { AuthorLesson, Result } from '@learning/contract';
import source from '../contents/exponential-01.json' with { type: 'json' };
import { components } from '../apps/studio/lib/components.js';
import { selectGeneration } from '../apps/studio/lib/select-generation.js';

/** 실제 모델이 한 번 답한 결과 */
type Answer =
    | { readonly kind: 'changes'; readonly changes: readonly ItemChange[] }
    | { readonly kind: 'question' | 'rejected'; readonly text: string };

interface Case {
    readonly request: string;
    readonly expected: string;
    readonly accepts: (answer: Answer) => boolean;
}

/** 바뀐 항목과 속성이 모두 이 목록에 있고 빠진 것도 없는지 확인한다. */
function changesOnly(...expected: readonly string[]): Case['accepts'] {
    return (answer) =>
        answer.kind === 'changes' &&
        JSON.stringify(answer.changes.map((change) => label(change))) === JSON.stringify(expected);
}

/** 예: `changed base max`, `removed q1`. 새로 지은 ID는 정할 수 없으므로 종류로 적는다. */
function label({ kind, id, type, fields }: ItemChange): string {
    if (kind === 'added') return `added ${type ?? 'variable'}`;
    if (kind === 'removed') return `removed ${id}`;
    const names = fields.map(({ path }) =>
        path.filter((part) => typeof part === 'string').join('.')
    );
    return `changed ${id} ${[...new Set(names)].join(' ')}`;
}

const CASES: readonly Case[] = [
    {
        request: '슬라이더 최댓값을 5로 바꾸고 x가 음수인 구간의 문제를 하나 추가해줘',
        expected: 'base의 최댓값만 바꾸고 문제를 하나 추가한다',
        accepts: changesOnly('changed base max', 'added basic.multipleChoice'),
    },
    {
        request: '첫 번째 문제를 삭제해줘',
        expected: 'q1만 삭제한다',
        accepts: changesOnly('removed q1'),
    },
    {
        request: '두 번째 문제의 힌트를 더 짧게 고쳐줘',
        expected: 'q2의 힌트만 바꾼다',
        accepts: changesOnly('changed q2 assessment.hints'),
    },
    {
        request: '문제를 더 쉽게 바꿔줘',
        expected: '어느 문제를 어떻게 바꿀지 되묻는다',
        accepts: ({ kind }) => kind === 'question',
    },
    {
        request: '수업을 더 재미있게 만들어줘',
        expected: '무엇을 바꿀지 되묻는다',
        accepts: ({ kind }) => kind === 'question',
    },
    {
        request: '학습 목표를 더 쉬운 말로 바꿔줘',
        expected: '되묻지 않고 학습 목표만 바꾼다',
        accepts: changesOnly('changed exponential-01 objective'),
    },
    {
        request: '밑의 최솟값을 0으로 바꿔줘',
        expected: '할 수 없다고 알리거나 수업 검사에서 거부한다',
        accepts: (answer) =>
            answer.kind === 'question' ||
            (answer.kind === 'rejected' && answer.text.startsWith('invalidLesson')),
    },
];

function read(lesson: AuthorLesson, result: Result<EditOutcome, EditRejection>): Answer {
    if (!result.ok) {
        const { code, issues } = result.error;
        const reasons = issues.map(({ message }) => message).join(' / ');
        return { kind: 'rejected', text: `${code} ${reasons}` };
    }
    if (result.value.kind === 'question') return result.value;
    const { changes } = compareLessons(lesson.definition, result.value.lesson.definition);
    return { kind: 'changes', changes };
}

/** 정해 둔 요청을 한 번씩 보낸다. 요청마다 사용료나 요금제의 한도가 든다. */
async function verify(): Promise<boolean> {
    const { generation, scripted } = selectGeneration(process.env);
    if (scripted) {
        console.error(
            '모델을 고르지 않았습니다. STUDIO_GENERATOR=codex를 적거나 OPENAI_API_KEY를 넣어 주세요.'
        );
        return false;
    }
    const lesson = validateLesson(components, source);
    if (!lesson.ok) throw new Error('예시 수업을 열 수 없습니다.');

    const authoring = createAuthoring({ components, generation, onError: console.error });
    let failures = 0;
    for (const { request, expected, accepts } of CASES) {
        const result = await authoring.propose({ text: request, lesson: lesson.value });
        const answer = read(lesson.value, result);
        const passed = accepts(answer);
        if (!passed) failures += 1;
        console.log(`\n${passed ? '통과' : '실패'} · ${request}\n기대: ${expected}`);
        console.log(JSON.stringify(answer.kind === 'changes' ? answer.changes : answer, null, 2));
    }
    console.log(`\n${String(CASES.length)}개 중 ${String(failures)}개 실패`);
    return failures === 0;
}

process.exitCode = (await verify()) ? 0 : 1;
