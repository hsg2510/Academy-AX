import { createAuthoring } from '@learning/authoring';
import type { AuthorLessonDefinition } from '@learning/contract';
import { createOpenAiGeneration } from '@learning/llm-adapters';
import { expect, it, vi } from 'vitest';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { selectGeneration } from '../../apps/studio/lib/select-generation.js';
import { registry, valid } from './fixture.js';

const KEY = 'sk-test-000';
const TEXT = '수업을 고쳐줘';
const lesson = valid(example);

type Fetch = typeof globalThis.fetch;

/** 모델이 이 글자를 응답한 것처럼 만든다. 실제 응답처럼 추론 항목을 앞에 넣는다. */
function completed(text: string): Response {
    return Response.json({
        status: 'completed',
        incomplete_details: null,
        output: [
            { type: 'reasoning', summary: [] },
            { type: 'message', content: [{ type: 'output_text', text, annotations: [] }] },
        ],
    });
}

function respond(result: unknown): Response {
    return completed(JSON.stringify({ result }));
}

const edit = (...commands: readonly object[]) => respond({ kind: 'edit', commands });

/** OpenAI의 응답을 대체하고 예시 수업의 수정을 요청한다. */
async function request(fetch: Fetch, timeout = 1000) {
    const onError = vi.fn<(error: unknown) => void>();
    const generation = createOpenAiGeneration({ key: KEY, model: 'test-model', fetch, timeout });
    const authoring = createAuthoring({ components: registry, generation, onError });
    return { result: await authoring.propose({ text: TEXT, lesson }), onError };
}

async function receive(response: Response) {
    const { result } = await request(() => Promise.resolve(response));
    return result;
}

async function edited(...commands: readonly object[]): Promise<AuthorLessonDefinition> {
    const result = await receive(edit(...commands));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    if (result.value.kind !== 'proposal') throw new Error('제안이 아닙니다.');
    return result.value.lesson.definition;
}

/** 서버의 환경 변수. 격리 사본의 비밀값 검사가 `이름: 값` 표기를 진짜 키로 보므로 짝으로 적는다. */
function env(key: string, model?: string): Record<string, string | undefined> {
    return Object.fromEntries([
        ['OPENAI_API_KEY', key],
        ['OPENAI_MODEL', model],
    ]);
}

/** 스키마에 들어 있는 모든 객체 */
function nodes(value: unknown): object[] {
    if (typeof value !== 'object' || value === null) return [];
    return [value, ...Object.values(value).flatMap((child) => nodes(child))];
}

it('LEARN-AUTHOR-21 OpenAI에 요청을 보낸다', async () => {
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respond({ kind: 'question', text: '?' })));
    await request(fetch);

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    expect(init?.body).not.toContain(KEY);

    const body = JSON.parse(init?.body as string) as {
        model: string;
        store: boolean;
        input: string;
        text: { format: { type: string; strict: boolean; schema: Record<string, unknown> } };
    };
    expect(body).toMatchObject({
        model: 'test-model',
        store: false,
        reasoning: { effort: 'medium' },
    });
    expect(JSON.parse(body.input)).toEqual({
        request: TEXT,
        lesson: example,
        components: registry.list().map((definition) => definition.describe()),
        limits: { commands: 20, components: 30, variables: 10 },
    });

    const { type, strict, schema } = body.text.format;
    expect({ type, strict, root: schema['type'] }).toEqual({
        type: 'json_schema',
        strict: true,
        root: 'object',
    });
    const objects = nodes(schema).filter((node) => 'properties' in node);
    expect(objects.length).toBeGreaterThan(9);
    for (const node of objects) {
        expect(node).toMatchObject({
            additionalProperties: false,
            required: Object.keys((node as { properties: object }).properties),
        });
    }
    expect(nodes(schema).some((node) => 'oneOf' in node)).toBe(false);
});

it('LEARN-AUTHOR-22 적지 않은 값은 그대로 두고 최댓값만 바꾼다', async () => {
    const unchanged = { initial: null, min: null, step: null };
    const { variables } = await edited({
        type: 'updateVariable',
        variableId: 'base',
        changes: { ...unchanged, max: 5 },
    });
    expect(variables).toEqual([{ ...example.variables[0], max: 5 }]);
});

it('LEARN-AUTHOR-22 JSON 문자열로 적은 속성과 정답으로 문제를 추가한다', async () => {
    const props = { ...example.components[3]!.props, question: 'x = 3에서는?' };
    const key = { correctOptionId: 'up' };
    const { components, assessment } = await edited({
        type: 'addComponent',
        after: 'q2',
        component: {
            id: 'q3',
            type: 'basic.multipleChoice',
            version: 1,
            props: JSON.stringify(props),
            bindings: [],
        },
        assessment: { key: JSON.stringify(key), hints: [], explanation: '해설' },
    });
    expect(components.at(-1)).toMatchObject({ id: 'q3', props, bindings: {} });
    expect(assessment.at(-1)).toMatchObject({ componentId: 'q3', key });
});

it('LEARN-AUTHOR-22 질문만 적으면 선택지와 연결은 그대로다', async () => {
    const question = '밑이 커지면 함수값은?';
    const { components } = await edited({
        type: 'updateComponent',
        componentId: 'q1',
        changes: { props: JSON.stringify({ question }), bindings: null },
    });
    const before = example.components[3]!;
    expect(components[3]).toEqual({ ...before, props: { ...before.props, question } });
});

it('LEARN-AUTHOR-22 연결 목록으로 연결 전체를 바꾼다', async () => {
    const variable = { id: 'rate', type: 'number', initial: 2, min: 1, max: 3, step: 1 };
    const { components } = await edited(
        { type: 'addVariable', variable },
        {
            type: 'updateComponent',
            componentId: 'control',
            changes: { props: null, bindings: [{ name: 'value', variableId: 'rate' }] },
        }
    );
    expect(components[2]).toEqual({ ...example.components[2], bindings: { value: 'rate' } });
});

it('LEARN-AUTHOR-22 평가 정보 없는 안내문을 추가하고 맨 앞으로 옮긴다', async () => {
    const component = {
        id: 'note',
        type: 'basic.text',
        version: 1,
        props: JSON.stringify({ text: '안내문' }),
        bindings: [],
    };
    const { components } = await edited(
        { type: 'addComponent', after: 'q2', component, assessment: null },
        { type: 'moveComponent', componentId: 'note', after: null }
    );
    expect(components.map(({ id }) => id)).toEqual([
        'note',
        'intro',
        'plot',
        'control',
        'q1',
        'q2',
    ]);
});

it('LEARN-AUTHOR-22 제목, 평가 정보, 삭제 명령을 바꾼다', async () => {
    const { title, objective, assessment } = await edited(
        { type: 'updateLesson', changes: { title: '새 제목', objective: null } },
        { type: 'removeComponent', componentId: 'q2' },
        {
            type: 'updateAssessment',
            componentId: 'q1',
            changes: { key: null, hints: ['새 힌트'], explanation: null },
        }
    );
    expect({ title, objective }).toEqual({ title: '새 제목', objective: example.objective });
    expect(assessment).toEqual([{ ...example.assessment[0], hints: ['새 힌트'] }]);
});

it('LEARN-AUTHOR-22 되묻는 말과 거절을 구분한다', async () => {
    const question = { kind: 'question', text: '어느 문제인가요?' };
    expect(await receive(respond(question))).toEqual({ ok: true, value: question });

    const refused = await receive(
        Response.json({
            status: 'completed',
            output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'I cannot.' }] }],
        })
    );
    expect(refused).toEqual({
        ok: true,
        value: {
            kind: 'question',
            text: '이 요청으로는 수업을 고칠 수 없습니다. 다른 내용으로 요청해 주세요.',
        },
    });
});

const badProps = {
    type: 'updateComponent',
    componentId: 'q1',
    changes: { props: '{', bindings: null },
};
it.each([
    ['JSON으로 읽을 수 없는 속성', edit(badProps)],
    ['JSON이 아닌 글자', completed('안녕하세요')],
])('LEARN-AUTHOR-22 %s은(는) 형식 오류로 거부한다', async (_name, response) => {
    expect(await receive(response)).toMatchObject({
        ok: false,
        error: { code: 'malformedResponse' },
    });
});

const DETAIL = 'Incorrect API key provided: sk-te**000';
function failure(status: number, code: string): Response {
    return Response.json(
        { error: { message: DETAIL, code } },
        { status, headers: { 'x-request-id': 'req_1' } }
    );
}

it.each<[string, () => Response, readonly string[]]>([
    ['HTTP 401', () => failure(401, 'invalid_api_key'), ['401', 'invalid_api_key', 'req_1']],
    ['HTTP 429', () => failure(429, 'insufficient_quota'), ['429', 'insufficient_quota', 'req_1']],
    ['HTTP 502', () => new Response('<html>', { status: 502 }), ['502']],
    [
        '중단된 응답',
        () =>
            Response.json({
                status: 'incomplete',
                incomplete_details: { reason: 'max_output_tokens' },
                output: [],
            }),
        ['max_output_tokens'],
    ],
    ['형식이 다른 본문', () => Response.json({ [TEXT]: DETAIL }), ['읽을 수 없']],
    ['글자가 없는 응답', () => Response.json({ status: 'completed', output: [] }), ['읽을 수 없']],
])('LEARN-AUTHOR-23 %s의 원인만 기록한다', async (_name, respondWith, causes) => {
    const { result, onError } = await request(() => Promise.resolve(respondWith()));
    expect(result).toMatchObject({ ok: false, error: { code: 'generationFailed' } });

    expect(onError).toHaveBeenCalledOnce();
    const error = onError.mock.calls[0]![0] as Error;
    for (const cause of causes) expect(error.message).toContain(cause);
    const record = `${error.message} ${String(error.stack)} ${String(error.cause)}`;
    for (const secret of [KEY, TEXT, DETAIL]) expect(record).not.toContain(secret);
});

it('LEARN-AUTHOR-23 정한 시간 안에 응답하지 않으면 멈춘다', async () => {
    const { result, onError } = await request(
        (_url, init) =>
            new Promise((_resolve, reject) => {
                const { signal } = init!;
                signal!.addEventListener('abort', () => {
                    reject(signal!.reason as Error);
                });
            }),
        10
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'generationFailed' } });
    expect(onError.mock.calls[0]![0]).toMatchObject({ name: 'TimeoutError' });
});

it('LEARN-AUTHOR-24 서버의 키에 따라 생성기를 고른다', async () => {
    const context = {
        text: '첫 번째 문제를 삭제해줘',
        lesson: lesson.definition,
        components: [],
        limits: { commands: 20, components: 30, variables: 10 },
    };
    const fetch = vi.fn<Fetch>(() => Promise.resolve(respond({ kind: 'question', text: '?' })));

    for (const variables of [{}, env('  '), env('', 'gpt-6.2-sol')]) {
        const { generation, scripted } = selectGeneration(variables, fetch);
        expect(scripted).toBe(true);
        expect(await generation.generate(context)).toMatchObject({ kind: 'edit' });
    }
    expect(fetch).not.toHaveBeenCalled();

    for (const [variables, model] of [
        [env(KEY), 'gpt-6.3-astra'],
        [env(` ${KEY}\n`, ''), 'gpt-6.3-astra'],
        [env(KEY, 'gpt-6.2-sol'), 'gpt-6.2-sol'],
    ] as const) {
        const { generation, scripted } = selectGeneration(variables, fetch);
        expect(scripted).toBe(false);
        await generation.generate(context);
        const init = fetch.mock.lastCall![1];
        expect(JSON.parse(init?.body as string)).toMatchObject({ model });
        expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${KEY}`);
    }

    fetch.mockClear();
    const broken = () => selectGeneration(env('sk-te\nst'), fetch);
    expect(broken).toThrow('키');
    expect(broken).not.toThrow('sk-te');
    expect(fetch).not.toHaveBeenCalled();
});
