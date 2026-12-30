import { compareLessons, createAuthoring } from '@learning/authoring';
import type { EditOutcome, EditRejection, GenerationPort } from '@learning/authoring';
import type { AuthorLessonDefinition, Result } from '@learning/contract';
import { createOpenAiGeneration } from '@learning/llm-adapters';
import { expect, it, vi } from 'vitest';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { createProposalHandler } from '../../apps/studio/lib/proposal-handler.js';
import { listRequests, scriptedGeneration } from '../../apps/studio/lib/scripted-generation.js';
import { registry, valid } from './fixture.js';

const TEXT = '지수함수 수업을 만들어줘';
const { schemaVersion: _version, id: _id, tutorPolicy, ...content } = example;

function authoringWith(generate: GenerationPort['generate'], onError = vi.fn()) {
    return createAuthoring({ components: registry, generation: { generate }, onError });
}

function create(generate: GenerationPort['generate']): Promise<Result<EditOutcome, EditRejection>> {
    return authoringWith(generate).create({ text: TEXT, lessonId: 'new-1' });
}

const answer = (lesson: object) => () => Promise.resolve({ kind: 'create', lesson });
const many = (count: number, make: (id: string) => object) =>
    Array.from({ length: count }, (_, index) => make(`extra-${String(index)}`));
const note = (id: string, type = 'basic.text') => ({
    id,
    type,
    version: 1,
    props: { text: '안내문' },
    bindings: {},
});
const spare = (id: string) => ({ id, type: 'number', initial: 0, min: 0, max: 1, step: 1 });
const [base] = content.variables;

it('LEARN-CREATE-02 수업 ID와 튜터 정책은 코드가 정하고 나머지는 응답한 그대로다', async () => {
    const generate = vi.fn<GenerationPort['generate']>(answer(content));
    const result = await create(generate);
    if (!result.ok || result.value.kind !== 'proposal') throw new Error(JSON.stringify(result));
    expect(result.value.lesson.definition).toEqual({
        schemaVersion: 2,
        id: 'new-1',
        tutorPolicy: { strategy: 'socratic', allowDirectAnswer: false },
        ...content,
    });
    expect(generate).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ text: TEXT, lesson: null })
    );
});

it.each<[string, GenerationPort['generate'], string]>([
    ['예외', () => Promise.reject(new Error('연결 실패')), 'generationFailed'],
    [
        '부분 수정 명령',
        () =>
            Promise.resolve({
                kind: 'edit',
                commands: [{ type: 'removeComponent', componentId: 'q1' }],
            }),
        'malformedResponse',
    ],
    ['수업 ID', answer({ ...content, id: 'mine' }), 'malformedResponse'],
    ['튜터 정책', answer({ ...content, tutorPolicy }), 'malformedResponse'],
    [
        '컴포넌트가 없는 수업',
        answer({ ...content, components: [], assessment: [] }),
        'malformedResponse',
    ],
    [
        '컴포넌트 31개',
        answer({ ...content, components: [...content.components, ...many(26, note)] }),
        'limitExceeded',
    ],
    ['변수 11개', answer({ ...content, variables: [base, ...many(10, spare)] }), 'limitExceeded'],
    [
        '등록하지 않은 종류',
        answer({ ...content, components: [...content.components, note('n1', 'x.y')] }),
        'invalidLesson',
    ],
    ['평가 정보가 없는 문제', answer({ ...content, assessment: [] }), 'invalidLesson'],
    [
        '최솟값에서 계산할 수 없는 밑',
        answer({ ...content, variables: [{ ...base, min: 0 }] }),
        'invalidLesson',
    ],
])('LEARN-CREATE-06 %s은(는) 이유를 알리고 거부한다', async (_name, generate, code) => {
    const result = await create(generate);
    expect(result).toMatchObject({ ok: false, error: { code } });
    const issues = result.ok ? [] : result.error.issues;
    expect(issues.length).toBeGreaterThan(0);
    for (const { message } of issues) expect(message).not.toBe('');
});

it('LEARN-CREATE-06 빈 요청에는 생성기를 부르지 않는다', async () => {
    const generate = vi.fn(answer(content));
    const result = await authoringWith(generate).create({ text: '  ', lessonId: 'new-1' });
    expect(result).toMatchObject({ ok: false, error: { code: 'invalidRequest' } });
    expect(generate).not.toHaveBeenCalled();
});

it('LEARN-CREATE-07 부분 수정의 응답으로 새 수업을 받지 않는다', async () => {
    const result = await authoringWith(answer(content)).propose({
        text: '제목을 바꿔줘',
        lesson: valid(example),
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'malformedResponse' } });
});

it('LEARN-CREATE-09 서버는 새 수업마다 다른 ID를 붙인다', async () => {
    const handle = createProposalHandler({
        components: registry,
        generation: scriptedGeneration,
        onError: vi.fn(),
    });
    const send = (body: object) =>
        handle(
            new Request('http://studio.test/api/proposals', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(body),
            })
        );
    const [text] = listRequests(null);
    const missing = await send({ text });
    expect(missing.status).toBe(400);

    const ids = new Set<string>();
    for (let count = 0; count < 2; count += 1) {
        const response = await send({ text, lesson: null });
        expect(response.status).toBe(200);
        const body = (await response.json()) as { kind: string; lesson: AuthorLessonDefinition };
        expect(body.kind).toBe('proposal');
        ids.add(valid(body.lesson).definition.id);
    }
    expect(ids.size).toBe(2);
});

/** 스키마에 들어 있는 모든 객체 */
function nodes(value: unknown): object[] {
    if (typeof value !== 'object' || value === null) return [];
    return [value, ...Object.values(value).flatMap((child) => nodes(child))];
}

/** 모델이 응답하는 모양의 새 수업. 속성과 정답은 JSON 문자열이다. */
const wired = {
    ...content,
    components: content.components.map((node) => ({
        ...node,
        props: JSON.stringify(node.props),
        bindings: Object.entries(node.bindings).map(([name, variableId]) => ({ name, variableId })),
    })),
    assessment: content.assessment.map((item) => ({ ...item, key: JSON.stringify(item.key) })),
};

it('LEARN-CREATE-10 OpenAI에 새 수업의 지시와 응답 형식을 보내고 답을 수업으로 바꾼다', async () => {
    const text = JSON.stringify({ result: { kind: 'create', lesson: wired } });
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
        Promise.resolve(
            Response.json({
                status: 'completed',
                incomplete_details: null,
                output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
            })
        )
    );
    const generation = createOpenAiGeneration({ key: 'sk-test-000', model: 'test-model', fetch });
    const result = await create((context) => generation.generate(context));
    if (!result.ok || result.value.kind !== 'proposal') throw new Error(JSON.stringify(result));
    expect(result.value.lesson.definition).toMatchObject(content);

    const body = JSON.parse(fetch.mock.calls[0]?.[1]?.body as string) as {
        input: string;
        instructions: string;
        text: { format: { schema: object } };
    };
    expect(JSON.parse(body.input)).toEqual({
        request: TEXT,
        lesson: null,
        components: registry.list().map((definition) => definition.describe()),
        limits: { commands: 20, components: 30, variables: 10 },
    });
    expect(body.instructions).toContain('새 수업');
    expect(body.instructions).not.toContain('updateComponent');

    const { schema } = body.text.format;
    expect(JSON.stringify(schema)).toContain('"create"');
    expect(JSON.stringify(schema)).not.toContain('commands');
    const objects = nodes(schema).filter((node) => 'properties' in node);
    expect(objects.length).toBeGreaterThan(5);
    for (const node of objects) {
        expect(node).toMatchObject({
            additionalProperties: false,
            required: Object.keys((node as { properties: object }).properties),
        });
    }
    expect(nodes(schema).some((node) => 'oneOf' in node)).toBe(false);
});

it('LEARN-CREATE-12 이전 수업이 없으면 모든 항목을 추가로 비교한다', () => {
    const { changes, unchanged } = compareLessons(undefined, valid(example).definition);
    expect(changes.map(({ kind, id }) => [kind, id])).toEqual(
        ['exponential-01', 'base', 'intro', 'plot', 'control', 'q1', 'q2'].map((id) => [
            'added',
            id,
        ])
    );
    expect(unchanged).toEqual([]);
});
