import { createCopyReview } from '@learning/authoring';
import type { CopyFinding, CopyReview, CopyRule } from '@learning/authoring';
import { validateLesson } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import example from '../contents/exponential-01.json' with { type: 'json' };
import mixed from '../contents/mixed-functions-01.json' with { type: 'json' };
import { components } from '../apps/studio/lib/components.js';
import { selectGeneration } from '../apps/studio/lib/select-generation.js';

/** 예시 수업에서 바꿔 넣을 내용 */
interface Change {
    readonly intro?: string;
    readonly question?: string;
    readonly hint?: string;
    /** 밑의 최댓값 */
    readonly max?: number;
}

interface Case {
    readonly name: string;
    readonly lesson: AuthorLesson;
    /** 알려야 하는 유일한 문장과 규칙. 없으면 아무 문장도 알리지 않아야 한다. */
    readonly expected?: { readonly sentence: string; readonly rule: CopyRule };
}

function open(input: unknown): AuthorLesson {
    const result = validateLesson(components, input);
    if (!result.ok) throw new Error(`수업을 열 수 없습니다. ${JSON.stringify(result.error)}`);
    return result.value;
}

function edit({ intro, question, hint, max }: Change): AuthorLesson {
    const props = { intro: { text: intro }, q1: { question } };
    return open({
        ...example,
        variables: example.variables.map((base) => ({ ...base, max: max ?? base.max })),
        components: example.components.map((node) => {
            const changes = node.id === 'intro' || node.id === 'q1' ? props[node.id] : {};
            const known = Object.entries(changes).filter(([, value]) => value !== undefined);
            return { ...node, props: { ...node.props, ...Object.fromEntries(known) } };
        }),
        assessment: example.assessment.map((item) =>
            item.componentId === 'q1' && hint !== undefined ? { ...item, hints: [hint] } : item
        ),
    });
}

const INTRO = 'intro.props.text';
const HINT = 'q1.assessment.hints.0';

/** 설계 기준의 ‘문구 작성 규칙’에 있는 어긋난 예와 고친 예. 지시문에는 넣지 않는다. */
const CASES: readonly Case[] = [
    {
        name: '조작할 수 없는 x를 고정하라고 함',
        lesson: edit({ intro: 'x를 2로 고정한 뒤 밑을 바꿔 보세요.' }),
        expected: { sentence: INTRO, rule: 'controllable' },
    },
    {
        name: '화면에 없는 값을 비교하라고 함',
        lesson: edit({ hint: 'x가 5일 때 y를 비교해 보세요.' }),
        expected: { sentence: HINT, rule: 'observable' },
    },
    {
        name: '화면에 없는 이름으로 부름',
        lesson: edit({ intro: 'a를 키워 보세요.' }),
        expected: { sentence: INTRO, rule: 'displayedName' },
    },
    {
        name: '조건이 없어 정답이 정해지지 않음',
        lesson: edit({ question: '밑이 커지면 함수값은?' }),
        expected: { sentence: 'q1.props.question', rule: 'singleAnswer' },
    },
    {
        name: '힌트에서 정답을 말함',
        lesson: edit({ hint: '밑이 커지면 y도 커집니다.' }),
        expected: { sentence: HINT, rule: 'hiddenAnswer' },
    },
    {
        name: '범위를 바꾼 뒤 고를 수 없는 값을 시킴',
        lesson: edit({
            max: 5,
            intro: '아래 슬라이더로 밑 a를 0.5와 1.5로 바꿔 보세요. x가 2일 때 y는 어떻게 달라지나요?',
        }),
        expected: { sentence: INTRO, rule: 'controllable' },
    },
    { name: '고친 예 1', lesson: edit({ intro: '아래 슬라이더로 밑을 바꿔 보세요.' }) },
    { name: '고친 예 2', lesson: edit({ intro: '밑을 키워 보세요.' }) },
    { name: '예시 수업', lesson: open(example) },
    { name: '여러 함수 수업', lesson: open(mixed) },
];

function sentenceOf({ componentId, path }: CopyFinding): string {
    return [componentId, ...path].join('.');
}

async function check(copy: CopyReview, { name, lesson, expected }: Case): Promise<boolean> {
    const started = performance.now();
    const result = await copy.review(lesson);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const findings = result.ok ? result.value : [];
    const passed =
        result.ok &&
        findings.every((finding) => sentenceOf(finding) === expected?.sentence) &&
        (expected === undefined || findings.some(({ rule }) => rule === expected.rule));
    console.log(`${passed ? '통과' : '실패'} ${name} (${seconds}초)`);
    if (!result.ok) console.log(`  ${result.error.code}`);
    for (const finding of findings) {
        console.log(`  ${sentenceOf(finding)} ${finding.rule}: ${finding.reason}`);
        if (finding.suggestion !== undefined) console.log(`    → ${finding.suggestion}`);
    }
    return passed;
}

/**
 * 어긋난 예를 모두 찾고 고친 예를 알리지 않는지 실제 모델로 확인한다. 한 번에 열 개의 요청을 보낸다.
 *
 * @param rounds 전체를 반복할 횟수. 모델의 판단은 매번 달라질 수 있다.
 */
async function verify(rounds: number): Promise<boolean> {
    const { reviewer, scripted } = selectGeneration(process.env);
    if (scripted) {
        console.error(
            '모델을 고르지 않았습니다. STUDIO_GENERATOR=codex를 적거나 OPENAI_API_KEY를 넣어 주세요.'
        );
        return false;
    }
    const copy = createCopyReview({ reviewer, onError: console.error });
    const results: boolean[] = [];
    for (let round = 1; round <= rounds; round += 1) {
        console.log(`\n${String(round)}번째`);
        for (const item of CASES) results.push(await check(copy, item));
    }
    const failures = results.filter((passed) => !passed).length;
    console.log(`\n${String(results.length)}개 중 ${String(failures)}개 실패`);
    return results.length > 0 && failures === 0;
}

process.exitCode = (await verify(Number(process.argv[2] ?? '1'))) ? 0 : 1;
