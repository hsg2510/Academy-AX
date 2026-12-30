import { compareLessons, createAuthoring } from '@learning/authoring';
import type { Authoring, EditOutcome, EditRejection, ItemChange } from '@learning/authoring';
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
    /** 고칠 수업. 생략하면 새 수업을 요청한다. */
    readonly lesson?: AuthorLesson;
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

const EDITS: readonly Case[] = [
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

const CREATE = '지수함수의 밑을 바꿔 그래프를 관찰하는 객관식 문제를 만들어줘';

/** 새 수업에 이 종류의 컴포넌트가 정한 개수만큼 있고, 문제마다 힌트가 있는지 확인한다. */
function creates(expected: Readonly<Record<string, number>>): Case['accepts'] {
    return (answer) => {
        if (answer.kind !== 'changes') return false;
        const { changes } = answer;
        const count = (type: string) => changes.filter((change) => change.type === type).length;
        const hints = changes.filter(({ fields }) =>
            fields.some(({ path, after }) => path[1] === 'hints' && JSON.stringify(after) !== '[]')
        );
        return (
            Object.entries(expected).every(([type, amount]) => count(type) === amount) &&
            count('basic.text') > 0 &&
            hints.length === count('basic.multipleChoice')
        );
    };
}

const CREATIONS: readonly Case[] = [
    {
        request: CREATE,
        expected: '안내문, 그래프, 슬라이더, 문제 하나와 힌트가 든 수업을 만든다',
        accepts: creates({
            'math.functionGraph': 1,
            'basic.slider': 1,
            'basic.multipleChoice': 1,
        }),
    },
    {
        request: '일차함수의 기울기와 y절편을 바꿔 보는 수업을 문제 두 개로 만들어줘',
        expected: '그래프, 슬라이더 두 개, 문제 두 개와 힌트가 든 수업을 만든다',
        accepts: creates({
            'math.functionGraph': 1,
            'basic.slider': 2,
            'basic.multipleChoice': 2,
        }),
    },
    {
        request: '수업 하나 만들어줘',
        expected: '어떤 수업을 만들지 되묻는다',
        accepts: ({ kind }) => kind === 'question',
    },
    {
        request: '사인함수의 주기를 바꿔 보는 수업을 만들어줘',
        expected: '만들 수 없다고 알린다',
        accepts: ({ kind }) => kind === 'question',
    },
];

/** 새로 만든 수업에 이어서 보내는 요청. 설계 기준의 시나리오 2다. */
function extend(lesson: AuthorLesson): Case {
    const [variable] = lesson.definition.variables;
    return {
        lesson,
        request: '범위를 1.2~5로 바꾸고 x가 음수인 문제를 하나 더 추가해줘',
        expected: '범위를 바꾸고 문제를 하나 추가한다. 기존 문제는 그대로다',
        accepts: (answer) => {
            if (answer.kind !== 'changes') return false;
            const range = answer.changes.find(({ id }) => id === variable?.id);
            const ends = new Map(range?.fields.map(({ path, after }) => [path[0], after]));
            return (
                (ends.get('min') ?? variable?.min) === 1.2 &&
                (ends.get('max') ?? variable?.max) === 5 &&
                answer.changes.filter(({ kind }) => kind === 'added').length === 1 &&
                answer.changes.every(
                    ({ kind, type }) => kind === 'added' || type !== 'basic.multipleChoice'
                )
            );
        },
    };
}

function read(
    lesson: AuthorLesson | undefined,
    result: Result<EditOutcome, EditRejection>
): Answer {
    if (!result.ok) {
        const { code, issues } = result.error;
        const reasons = issues.map(({ message }) => message).join(' / ');
        return { kind: 'rejected', text: `${code} ${reasons}` };
    }
    if (result.value.kind === 'question') return result.value;
    const { changes } = compareLessons(lesson?.definition, result.value.lesson.definition);
    return { kind: 'changes', changes };
}

/** 요청 하나를 보내고 결과와 걸린 시간을 출력한다. */
async function check(authoring: Authoring, { lesson, ...item }: Case): Promise<Checked> {
    const { request: text, expected, accepts } = item;
    const started = performance.now();
    const result = await (lesson
        ? authoring.propose({ text, lesson })
        : authoring.create({ text, lessonId: 'verify-new' }));
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const answer = read(lesson, result);
    const passed = accepts(answer);
    console.log(`\n${passed ? '통과' : '실패'} · ${seconds}초 · ${text}\n기대: ${expected}`);
    console.log(JSON.stringify(answer.kind === 'changes' ? answer.changes : answer, null, 2));
    const proposed =
        result.ok && result.value.kind === 'proposal' ? result.value.lesson : undefined;
    return { passed, proposed };
}

interface Checked {
    readonly passed: boolean;
    /** 제안한 수업. 되묻거나 거부하면 undefined */
    readonly proposed: AuthorLesson | undefined;
}

/**
 * 정해 둔 요청을 한 번씩 보낸다. 요청마다 사용료나 요금제의 한도가 든다.
 *
 * @param filter 이 글자가 든 요청만 보낸다. 빈 글자이면 모두 보낸다.
 */
async function verify(filter: string): Promise<boolean> {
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
    const cases = [...EDITS.map((edit) => ({ ...edit, lesson: lesson.value })), ...CREATIONS];
    const results: boolean[] = [];
    for (const item of cases.filter(({ request }) => request.includes(filter))) {
        const { passed, proposed } = await check(authoring, item);
        results.push(passed);
        if (item.request !== CREATE) continue;
        const extended = proposed && (await check(authoring, extend(proposed)));
        results.push(extended?.passed ?? false);
    }
    const failures = results.filter((passed) => !passed).length;
    console.log(`\n${String(results.length)}개 중 ${String(failures)}개 실패`);
    return results.length > 0 && failures === 0;
}

process.exitCode = (await verify(process.argv[2] ?? '')) ? 0 : 1;
