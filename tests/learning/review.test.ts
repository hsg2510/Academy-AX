import { createCopyReview } from '@learning/authoring';
import type { ReviewContext, ReviewPort } from '@learning/authoring';
import { CONTRACT_VERSION, createRegistry, defineComponent } from '@learning/contract';
import type { AuthorLesson } from '@learning/contract';
import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import { createCodexReview, createOpenAiReview } from '@learning/llm-adapters';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { reduceDraft, reviewOf, startDraft } from '../../apps/studio/lib/draft-state.js';
import type { DraftEvent, DraftState } from '../../apps/studio/lib/draft-state.js';
import { createReviewHandler } from '../../apps/studio/lib/review-handler.js';
import { scriptedReview } from '../../apps/studio/lib/scripted-review.js';
import { change, registry, valid } from './fixture.js';

const INTRO = 'intro.props.text';
const HINT = 'q1.assessment.hints.0';
const lesson = valid(example);
const empty = { findings: [], mentions: [] };

async function review(respond: ReviewPort['review'], target: AuthorLesson = lesson) {
    const onError = vi.fn<(error: unknown) => void>();
    const reviewer = { review: vi.fn(respond) };
    const result = await createCopyReview({ reviewer, onError }).review(target);
    return { result, onError, reviewer };
}

/** 검토기가 이렇게 응답했을 때 교사에게 알리는 문장 */
async function findings(response: object, target?: AuthorLesson) {
    const { result } = await review(() => Promise.resolve({ ...empty, ...response }), target);
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
}

const finding = (rule: string, sentenceId = INTRO) => ({
    sentenceId,
    rule,
    reason: '이유',
    suggestion: '고칠 문장',
});
const control = (name: string, value: number | null = null, sentenceId = INTRO) => ({
    sentenceId,
    kind: 'control',
    name,
    value,
});
const observed = (name: string, value: number, sentenceId = INTRO) => ({
    sentenceId,
    kind: 'observed',
    name,
    value,
});

it('LEARN-REVIEW-07 문장, 조작 장치, 볼 수 있는 값을 화면의 순서대로 전달한다', async () => {
    const { reviewer } = await review(() => Promise.resolve(empty));
    const context = reviewer.review.mock.calls[0]![0];
    expect(context.lesson).toEqual(example);
    expect(context.sentences.map(({ id, role }) => [id, role])).toEqual([
        [INTRO, 'guide'],
        ['q1.props.question', 'question'],
        ['q1.props.options.0.text', 'option'],
        ['q1.props.options.1.text', 'option'],
        [HINT, 'hint'],
        ['q1.assessment.explanation', 'explanation'],
        ['q2.props.question', 'question'],
        ['q2.props.options.0.text', 'option'],
        ['q2.props.options.1.text', 'option'],
        ['q2.assessment.hints.0', 'hint'],
        ['q2.assessment.explanation', 'explanation'],
    ]);
    expect(context.sentences[0]).toEqual({
        id: INTRO,
        componentId: 'intro',
        path: ['props', 'text'],
        role: 'guide',
        text: example.components[0]!.props.text,
    });
    expect(context.controls).toEqual([{ name: '밑', min: 1.2, max: 4, step: 0.1 }]);
    expect(context.values).toEqual([{ name: 'x', numbers: [-1, 2] }]);
});

it('LEARN-REVIEW-07 검토할 문장이 없으면 검토기를 부르지 않는다', async () => {
    const silent = structuredClone(example);
    silent.components = silent.components.filter(({ id }) => id === 'plot' || id === 'control');
    silent.assessment = [];
    const { result, reviewer } = await review(() => Promise.resolve(empty), valid(silent));
    expect(result).toEqual({ ok: true, value: [] });
    expect(reviewer.review).not.toHaveBeenCalled();
});

it.each([
    ['조작 장치 ‘밑’', control('밑'), []],
    ['조작 장치 ‘밑 a’', control('밑 a'), []],
    ['조작 장치 ‘밑’의 값 4', control('밑', 4), []],
    ['조작 장치 ‘a’', control('a'), ['화면에 ‘a’(이)라는 조작 장치가 없습니다.']],
    ['조작 장치 ‘밑’의 값 0.5', control('밑', 0.5), ['‘밑’에서 0.5을(를) 고를 수 없습니다.']],
    ['조작 장치 ‘밑’의 값 1.25', control('밑', 1.25), ['‘밑’에서 1.25을(를) 고를 수 없습니다.']],
    ['x의 값 2', observed('x', 2), []],
    ['x의 값 5', observed('x', 5), ['x가 5인 값은 화면에 없습니다.']],
    ['y의 값 4', observed('y', 4), []],
])('LEARN-REVIEW-08 %s을(를) 화면과 비교한다', async (_name, mention, reasons) => {
    const found = await findings({ mentions: [mention] });
    expect(found.map(({ reason }) => reason)).toEqual(reasons);
    for (const item of found) {
        expect(item).toMatchObject({ componentId: 'intro', path: ['props', 'text'] });
        expect(item).not.toHaveProperty('suggestion');
    }
});

it('LEARN-REVIEW-08 안내문과 힌트만 화면과 비교한다', async () => {
    const ids = [INTRO, 'q1.props.question', HINT, 'q1.assessment.explanation'];
    const found = await findings({ mentions: ids.map((id) => observed('x', 5, id)) });
    expect(found.map(({ componentId, path }) => [componentId, ...path].join('.'))).toEqual([
        INTRO,
        HINT,
    ]);
});

it('LEARN-REVIEW-08 화면을 설명하지 않는 컴포넌트가 있으면 비교하지 않는다', async () => {
    const dial = defineComponent({
        type: 'test.dial',
        version: 1,
        description: '화면에 보이는 것을 설명하지 않는 장치',
        props: z.strictObject({ label: z.string() }),
        bindings: ['value'],
    });
    const plugin = { id: 'test', contractVersion: CONTRACT_VERSION, components: [dial] };
    const node = {
        id: 'dial',
        type: 'test.dial',
        version: 1,
        props: { label: 'a' },
        bindings: { value: 'base' },
    };
    const target = valid(
        { ...example, components: [...example.components, node] },
        createRegistry([basicPlugin, mathPlugin, plugin])
    );
    expect(await findings({ mentions: [control('a')] }, target)).toEqual([]);
});

it.each([
    ['이름이 틀렸다는 문제는 한 번만', 'displayedName', ['displayedName 이유']],
    [
        '다른 문제는 모두',
        'hiddenAnswer',
        ['hiddenAnswer 이유', 'displayedName 화면에 ‘a’(이)라는 조작 장치가 없습니다.'],
    ],
])('LEARN-REVIEW-09 검토기와 코드가 함께 찾으면 %s 알린다', async (_name, rule, expected) => {
    const found = await findings({ findings: [finding(rule)], mentions: [control('a')] });
    expect(found.map((item) => `${item.rule} ${item.reason}`)).toEqual(expected);
});

it('LEARN-REVIEW-09 같은 값을 두 번 말한 문장은 한 번만, 화면의 순서대로 알린다', async () => {
    const mentions = [observed('x', 5, HINT), observed('x', 5), observed('x', 5)];
    const found = await findings({ mentions });
    expect(found.map(({ componentId }) => componentId)).toEqual(['intro', 'q1']);
});

it.each<[string, () => Promise<unknown>, string]>([
    ['예외', () => Promise.reject(new Error('연결 실패')), 'reviewFailed'],
    ['문자열', () => Promise.resolve('문제없음'), 'malformedResponse'],
    [
        '규칙에 없는 이름',
        () => Promise.resolve({ ...empty, findings: [finding('polite')] }),
        'malformedResponse',
    ],
    [
        '수업에 없는 문장',
        () => Promise.resolve({ ...empty, findings: [finding('observable', 'q9.props.text')] }),
        'malformedResponse',
    ],
    [
        '비어 있는 이유',
        () => Promise.resolve({ ...empty, findings: [{ ...finding('observable'), reason: ' ' }] }),
        'malformedResponse',
    ],
])('LEARN-REVIEW-10 %s은(는) 결과로 쓰지 않는다', async (_name, respond, code) => {
    const { result, onError } = await review(respond);
    expect(result).toMatchObject({ ok: false, error: { code } });
    expect(onError).toHaveBeenCalledOnce();
});

const KEY = 'sk-test-000';
const REPLY = JSON.stringify({ findings: [finding('observable')], mentions: [] });

/** 스키마에 들어 있는 모든 객체 */
function nodes(value: unknown): object[] {
    if (typeof value !== 'object' || value === null) return [];
    return [value, ...Object.values(value).flatMap((child) => nodes(child))];
}

function openAi(content: object) {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
        Promise.resolve(
            Response.json({
                status: 'completed',
                output: [{ type: 'message', content: [content] }],
            })
        )
    );
    return { fetch, reviewer: createOpenAiReview({ key: KEY, model: 'test-model', fetch }) };
}

/** 모델이 받아야 하는 내용 */
async function expectedInput(): Promise<ReviewContext> {
    const { reviewer } = await review(() => Promise.resolve(empty));
    return reviewer.review.mock.calls[0]![0];
}

function expectReviewSchema(schema: unknown): void {
    const objects = nodes(schema).filter((node) => 'properties' in node);
    expect(objects.length).toBeGreaterThan(2);
    for (const node of objects) {
        expect(node).toMatchObject({
            additionalProperties: false,
            required: Object.keys((node as { properties: object }).properties),
        });
    }
    const lists = nodes(schema).flatMap((node) => ('enum' in node ? [node.enum] : []));
    expect(lists).toContainEqual(expect.arrayContaining([INTRO, HINT]));
    expect(nodes(schema).some((node) => 'oneOf' in node)).toBe(false);
}

it('LEARN-REVIEW-11 OpenAI에 검토 지시와 응답 형식을 보낸다', async () => {
    const { fetch, reviewer } = openAi({ type: 'output_text', text: REPLY });
    const { result } = await review((context) => reviewer.review(context));
    expect(result).toMatchObject({ ok: true, value: [{ rule: 'observable', reason: '이유' }] });

    const sent = fetch.mock.calls[0]![1]?.body as string;
    expect(sent).not.toContain(KEY);
    const body = JSON.parse(sent) as {
        instructions: string;
        input: string;
        text: { format: { strict: boolean; schema: unknown } };
    };
    expect(body).toMatchObject({ store: false, reasoning: { effort: 'medium' } });
    expect(body.instructions).toContain('검토');
    expect(JSON.parse(body.input)).toEqual(await expectedInput());
    expect(body.text.format.strict).toBe(true);
    expectReviewSchema(body.text.format.schema);
});

it('LEARN-REVIEW-11 모델이 거절하면 검토하지 못한 것으로 알린다', async () => {
    const { reviewer } = openAi({ type: 'refusal', refusal: 'I cannot.' });
    const { result, onError } = await review((context) => reviewer.review(context));
    expect(result).toMatchObject({ ok: false, error: { code: 'reviewFailed' } });
    expect(String(onError.mock.calls[0]![0])).not.toContain('I cannot.');
});

it('LEARN-REVIEW-11 Codex에도 같은 내용을 보낸다', async () => {
    const bin = mkdtempSync(path.join(tmpdir(), 'fake-codex-'));
    try {
        const record = JSON.stringify(path.join(bin, 'received.json'));
        const event = { type: 'item.completed', item: { type: 'agent_message', text: REPLY } };
        const source = `#!${process.execPath}
            const fs = require('node:fs');
            const args = process.argv;
            const schema = fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8');
            const input = fs.readFileSync(0, 'utf8');
            fs.writeFileSync(${record}, JSON.stringify({ input, schema: JSON.parse(schema) }));
            console.log(${JSON.stringify(JSON.stringify(event))});`;
        writeFileSync(path.join(bin, 'codex'), source, { mode: 0o755 });

        const reviewer = createCodexReview({ model: 'test-model', env: { PATH: bin } });
        const { result } = await review((context) => reviewer.review(context));
        expect(result).toMatchObject({ ok: true, value: [{ rule: 'observable' }] });
        const received = JSON.parse(readFileSync(path.join(bin, 'received.json'), 'utf8')) as {
            input: string;
            schema: unknown;
        };
        const json = received.input.slice(received.input.lastIndexOf('\n{'));
        expect(JSON.parse(json)).toEqual(await expectedInput());
        expectReviewSchema(received.schema);
    } finally {
        rmSync(bin, { recursive: true, force: true });
    }
});

function post(body: string, reviewer: ReviewPort = scriptedReview, type = 'application/json') {
    const handler = createReviewHandler({ components: registry, reviewer, onError: vi.fn() });
    const headers = { 'content-type': type };
    return handler(
        new Request('http://studio.test/api/reviews', { method: 'POST', headers, body })
    );
}

const body = JSON.stringify({ lesson: example });
const broken = JSON.stringify({ lesson: change(['title']) });
it.each([
    ['JSON 형식이라고 밝히지 않은 요청', body, 'text/plain'],
    ['수업이 없는 요청', '{}', 'application/json'],
    ['검증을 통과하지 못하는 수업', broken, 'application/json'],
])('LEARN-REVIEW-12 %s은(는) 400으로 거부한다', async (_name, sent, type) => {
    const { status } = await post(sent, scriptedReview, type);
    expect(status).toBe(400);
});

it('LEARN-REVIEW-12 검토한 결과와 검토하지 못한 결과를 구분해 응답한다', async () => {
    const reviewed = await post(body);
    expect(reviewed.status).toBe(200);
    expect(await reviewed.json()).toEqual({ kind: 'reviewed', findings: [] });

    const failed = await post(body, { review: () => Promise.reject(new Error('비밀 원인')) });
    expect(failed.status).toBe(200);
    expect(await failed.json()).toEqual({ kind: 'failed' });
});

const reviewed = (target: AuthorLesson): DraftEvent => ({
    type: 'reviewed',
    lesson: target,
    result: { kind: 'reviewed', findings: [] },
});
const propose = (target: AuthorLesson): DraftEvent => ({
    type: 'replied',
    result: { kind: 'proposal', lesson: target },
});
function play(state: DraftState, ...events: readonly DraftEvent[]): DraftState {
    let current = state;
    for (const event of events) current = reduceDraft(current, event);
    return current;
}

it('LEARN-REVIEW-13 버린 제안의 결과는 버리고 적용한 제안의 결과는 보여 준다', () => {
    const next = valid(example);
    const proposed = play(startDraft(lesson), propose(next));
    expect(reviewOf(proposed)).toEqual({ kind: 'waiting' });

    const discarded = play(proposed, { type: 'discarded' }, reviewed(next));
    expect(reviewOf(discarded)).toBeUndefined();
    expect(discarded.reviews.size).toBe(0);

    const applied = play(proposed, { type: 'applied' }, reviewed(next));
    expect(applied.lesson).toBe(next);
    expect(reviewOf(applied)).toEqual({ kind: 'reviewed', findings: [] });
});

it('LEARN-REVIEW-13 새 제안을 버리면 이전 수업의 결과를 다시 보여 준다', () => {
    const [first, second] = [valid(example), valid(example)];
    const applied = play(
        startDraft(lesson),
        propose(first),
        reviewed(first),
        { type: 'applied' },
        propose(second)
    );
    expect(reviewOf(applied)).toEqual({ kind: 'waiting' });
    const discarded = play(applied, { type: 'discarded' });
    expect(reviewOf(discarded)).toEqual({ kind: 'reviewed', findings: [] });
    expect(play(applied, { type: 'applied' }).reviews.size).toBe(1);
});
