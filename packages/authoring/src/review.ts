import { normalizeVariable, parse } from '@learning/contract';
import type {
    AuthorLesson,
    AuthorLessonDefinition,
    PropertyIssue,
    Result,
} from '@learning/contract';
import { z } from 'zod';
import { describeScreen } from './screen.js';
import type { Control, LessonScreen, Observable, Sentence } from './screen.js';

/**
 * 문구 작성 규칙
 * - `controllable` 학생이 조작할 수 있는 것만 시킨다.
 * - `observable` 힌트는 볼 수 있는 값을 가리킨다.
 * - `displayedName` 화면에 적힌 이름으로 부른다.
 * - `singleAnswer` 정답이 하나로 정해지게 조건을 적는다.
 * - `hiddenAnswer` 안내문, 문제, 힌트에서 정답을 말하지 않는다.
 */
export const COPY_RULES = [
    'controllable',
    'observable',
    'displayedName',
    'singleAnswer',
    'hiddenAnswer',
] as const;
export type CopyRule = (typeof COPY_RULES)[number];

/** 검토기에 전달하는 정보 */
export interface ReviewContext {
    readonly lesson: AuthorLessonDefinition;
    /** 검토할 문장. 하나 이상 있다. */
    readonly sentences: readonly Sentence[];
    readonly controls: readonly Control[];
    readonly values: readonly Observable[];
}

/** 문장이 문구 작성 규칙을 지켰는지 판단하는 외부 작업. 모델이나 고정 응답이 구현한다. */
export interface ReviewPort {
    /** @returns `Review` 형식의 응답. 신뢰하지 않고 다시 검사하므로 타입은 `unknown`이다. */
    readonly review: (context: ReviewContext) => Promise<unknown>;
}

/** 규칙에 어긋난 문장 하나. 한 문장이 여러 규칙에 어긋나면 여러 개다. */
export interface CopyFinding extends Pick<Sentence, 'componentId' | 'path' | 'text'> {
    readonly rule: CopyRule;
    readonly reason: string;
    /** 고칠 문장. 제안할 문장이 없으면 생략된다. */
    readonly suggestion?: string;
}

export interface ReviewRejection {
    /** `reviewFailed`는 검토기가 응답하지 못한 것, `malformedResponse`는 응답의 형식이 다른 것이다. */
    readonly code: 'reviewFailed' | 'malformedResponse';
    readonly issues: readonly PropertyIssue[];
}

/** 수업의 모든 문장을 검토한다. 상태가 없으며 수업을 바꾸지 않는다. */
export interface CopyReview {
    /** @returns 화면의 순서대로 적은 어긋난 문장. 없으면 빈 목록이다. */
    review(lesson: AuthorLesson): Promise<Result<readonly CopyFinding[], ReviewRejection>>;
}

export interface CopyReviewOptions {
    readonly reviewer: ReviewPort;
    /** 교사에게 보여 줄 수 없는 검토기의 오류를 기록한다. */
    readonly onError: (error: unknown) => void;
}

const sentenceId = z.string();
const reviewReply = z.strictObject({
    findings: z.array(
        z.strictObject({
            sentenceId,
            rule: z.enum(COPY_RULES),
            reason: z.string().trim().min(1),
            /** 고칠 문장. 없으면 null */
            suggestion: z.string().trim().min(1).nullable(),
        })
    ),
    /** 문장이 학생에게 바꾸거나 보라고 한 것. 화면에 있는지는 코드로 확인한다. */
    mentions: z.array(
        z.union([
            z.strictObject({
                sentenceId,
                kind: z.literal('control'),
                name: z.string(),
                /** 맞추라고 한 값. 값을 정하지 않았으면 null */
                value: z.number().nullable(),
            }),
            z.strictObject({
                sentenceId,
                kind: z.literal('observed'),
                name: z.string(),
                value: z.number(),
            }),
        ])
    ),
});

/** 검토기의 응답 형식 */
export type Review = z.infer<typeof reviewReply>;
type Mention = Review['mentions'][number];

/** 한 문장에서 찾은 문제 */
type Problem = Pick<CopyFinding, 'rule' | 'reason' | 'suggestion'>;

/** 검토기의 응답을 검사하고, 문장이 가리키는 장치와 값이 화면에 있는지 확인하는 검토를 만든다. */
export function createCopyReview(options: CopyReviewOptions): CopyReview {
    return Object.freeze({ review: (lesson: AuthorLesson) => reviewLesson(options, lesson) });
}

async function reviewLesson(
    { reviewer, onError }: CopyReviewOptions,
    lesson: AuthorLesson
): ReturnType<CopyReview['review']> {
    const screen = describeScreen(lesson);
    const { sentences, controls, values } = screen;
    if (sentences.length === 0) return { ok: true, value: [] };

    let response: unknown;
    try {
        response = await reviewer.review({
            lesson: lesson.definition,
            sentences,
            controls,
            values,
        });
    } catch (error) {
        onError(error);
        const message = '문구를 검토하는 서비스가 응답하지 않았습니다.';
        return reject('reviewFailed', [{ path: [], message }]);
    }
    const reply = readReview(response, sentences);
    if (reply.ok) return { ok: true, value: listFindings(reply.value, screen) };
    return malformed(reply.error, onError);
}

function malformed(
    issues: readonly PropertyIssue[],
    onError: CopyReviewOptions['onError']
): ReturnType<typeof reject> {
    const places = issues.map(({ path, message }) => `${path.join('.')} ${message}`);
    onError(new Error(`검토 결과의 형식이 잘못되었습니다. ${places.join(', ')}`));
    return reject('malformedResponse', issues);
}

function reject(
    code: ReviewRejection['code'],
    issues: readonly PropertyIssue[]
): { readonly ok: false; readonly error: ReviewRejection } {
    return { ok: false, error: { code, issues } };
}

/** 형식이 맞고 수업에 있는 문장만 가리키는 응답을 받는다. */
function readReview(
    response: unknown,
    sentences: readonly Sentence[]
): Result<Review, readonly PropertyIssue[]> {
    const parsed = parse(reviewReply, response);
    if (!parsed.ok) return parsed;
    const known = new Set(sentences.map(({ id }) => id));
    const unknown = (['findings', 'mentions'] as const).flatMap((key) =>
        parsed.value[key].flatMap((item, index) =>
            known.has(item.sentenceId)
                ? []
                : [{ path: [key, index, 'sentenceId'], message: '수업에 없는 문장입니다.' }]
        )
    );
    return unknown.length > 0 ? { ok: false, error: unknown } : parsed;
}

function listFindings({ findings, mentions }: Review, screen: LessonScreen): CopyFinding[] {
    return screen.sentences.flatMap(({ id, role, componentId, path, text }) => {
        const judged = findings
            .filter((item) => item.sentenceId === id)
            .map(({ rule, reason, suggestion }): Problem => ({
                rule,
                reason,
                ...(suggestion !== null && suggestion !== text && { suggestion }),
            }));
        // 문제의 값은 조건이고 해설의 값은 계산 과정일 수 있다.
        const guides = screen.complete && (role === 'guide' || role === 'hint');
        const checked = guides
            ? mentions
                  .filter((item) => item.sentenceId === id)
                  .flatMap((item) => checkMention(item, screen))
                  .filter((problem) => !judged.some((item) => isSameProblem(item, problem)))
            : [];
        const reasons = new Set<string>();
        return [...judged, ...checked].flatMap((problem) => {
            if (reasons.has(problem.reason)) return [];
            reasons.add(problem.reason);
            return [{ componentId, path, text, ...problem }];
        });
    });
}

/** @returns 문장이 가리키는 장치나 값이 화면에 없을 때의 문제. 있거나 알 수 없으면 빈 목록 */
function checkMention(mention: Mention, { controls, values }: LessonScreen): Problem[] {
    const { kind, name, value } = mention;
    if (kind === 'observed') return checkObserved(name, value, values);
    const named = controls.filter((item) => isSameName(item.name, name));
    if (named.length === 0) {
        const reason = `화면에 ‘${name}’(이)라는 조작 장치가 없습니다.`;
        return [{ rule: 'displayedName', reason }];
    }
    if (value === null || named.some((item) => canSelect(item, value))) return [];
    const names = named.map((item) => `‘${item.name}’`).join(', ');
    const reason = `${names}에서 ${String(value)}을(를) 고를 수 없습니다.`;
    return [{ rule: 'controllable', reason }];
}

function checkObserved(name: string, value: number, values: readonly Observable[]): Problem[] {
    const shown = values.filter((item) => item.name === name);
    // y처럼 조작에 따라 달라지는 값은 목록에 없어 확인할 수 없다.
    if (shown.length === 0 || shown.some(({ numbers }) => numbers.includes(value))) return [];
    return [{ rule: 'observable', reason: `${name}가 ${String(value)}인 값은 화면에 없습니다.` }];
}

function canSelect(control: Control, value: number): boolean {
    const variable = { id: '', type: 'number', initial: control.min, ...control } as const;
    return normalizeVariable(variable, value).ok;
}

/** 한쪽 이름의 낱말이 다른 쪽에 모두 있으면 같은 장치로 본다. 예: `밑`과 `밑 a` */
function isSameName(first: string, second: string): boolean {
    const [left, right] = [wordsOf(first), wordsOf(second)];
    return left.every((word) => right.includes(word)) || right.every((word) => left.includes(word));
}

function wordsOf(name: string): string[] {
    return name.split(/[^\p{L}\p{N}]+/u).filter((word) => word !== '');
}

/** 없는 장치를 가리키는 문장은 이름이 틀렸을 수도, 조작할 수 없는 것을 시켰을 수도 있다. */
function isSameProblem(judged: Problem, checked: Problem): boolean {
    const unknownControl = checked.rule === 'displayedName' && judged.rule === 'controllable';
    return judged.rule === checked.rule || unknownControl;
}
