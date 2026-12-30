import { compareLessons, createAuthoring } from '@learning/authoring';
import { basicPlugin } from '@learning/components-basic';
import { mathPlugin } from '@learning/components-math';
import { createRegistry } from '@learning/contract';
import type { EditCommand, EditOutcome, EditRejection, GenerationPort } from '@learning/authoring';
import type { AuthorLesson, AuthorLessonDefinition, Result } from '@learning/contract';
import { expect, it, vi } from 'vitest';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { createProposalHandler } from '../../apps/studio/lib/proposal-handler.js';
import { scriptedGeneration } from '../../apps/studio/lib/scripted-generation.js';
import { registry, valid } from './fixture.js';
import { geometry } from './geometry.js';

const ADD_REQUEST = '슬라이더 최댓값을 5로 바꾸고 문제를 하나 추가해줘';

const lesson = valid(example);

function propose(
    generate: GenerationPort['generate'],
    text = '고쳐줘',
    base: AuthorLesson = lesson,
    onError = vi.fn()
): Promise<Result<EditOutcome, EditRejection>> {
    const options = { components: registry, generation: { generate }, onError };
    return createAuthoring(options).propose({ text, lesson: base });
}

function edit(...commands: readonly unknown[]): () => Promise<unknown> {
    return () => Promise.resolve({ kind: 'edit', commands });
}

/** 명령을 적용한 제안의 수업 원본 */
async function edited(...commands: readonly EditCommand[]): Promise<AuthorLessonDefinition> {
    const result = await propose(edit(...commands));
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    if (result.value.kind !== 'proposal') throw new Error('제안이 아닙니다.');
    return result.value.lesson.definition;
}

function componentIds({ components }: AuthorLessonDefinition): string[] {
    return components.map(({ id }) => id);
}

const note = (id: string) => ({
    id,
    type: 'basic.text',
    version: 1,
    props: { text: '안내문' },
    bindings: {},
});
const addNote = (id: string): EditCommand => ({
    type: 'addComponent',
    after: null,
    component: note(id),
});
const spare = (id: string) => ({
    id,
    type: 'number' as const,
    initial: 0,
    min: 0,
    max: 1,
    step: 1,
});
const q1 = example.components[3];
const many = (count: number, make: (id: string) => unknown) =>
    Array.from({ length: count }, (_, index) => make(`extra-${String(index)}`));
const remove = (componentId: string): EditCommand => ({ type: 'removeComponent', componentId });

/** 컴포넌트나 평가 정보를 고치는 명령 */
function update<T extends 'updateComponent' | 'updateAssessment' = 'updateComponent'>(
    componentId: string,
    changes: Extract<EditCommand, { type: T }>['changes'],
    type?: T
): EditCommand {
    return { type: type ?? 'updateComponent', componentId, changes } as EditCommand;
}

const max = (value: number): EditCommand => ({
    type: 'updateVariable',
    variableId: 'base',
    changes: { max: value },
});

it('LEARN-AUTHOR-02 명령에 적지 않은 내용은 바뀌지 않는다', async () => {
    const before = structuredClone(lesson.definition);
    const result = await propose((context) => scriptedGeneration.generate(context), ADD_REQUEST);
    if (!result.ok || result.value.kind !== 'proposal') throw new Error(JSON.stringify(result));
    const after = result.value.lesson.definition;

    expect(componentIds(after)).toEqual(['intro', 'plot', 'control', 'q1', 'q2', 'q3']);
    expect({
        ...after,
        variables: after.variables.map((variable) => ({ ...variable, max: 4 })),
        components: after.components.filter(({ id }) => id !== 'q3'),
        assessment: after.assessment.filter(({ componentId }) => componentId !== 'q3'),
    }).toEqual(example);
    expect(after.variables).toMatchObject([{ id: 'base', max: 5 }]);
    expect(lesson.definition).toEqual(before);
});

const add = (changes: object) => ({
    ...addNote('q3'),
    component: { ...note('q3'), ...changes },
});
const wrongKey = update('q1', { key: { correctOptionId: 'same' } }, 'updateAssessment');
const tooMany = many(10, (id) => ({ type: 'addVariable', variable: spare(id) }));

it.each([
    ['예외', () => Promise.reject(new Error('연결 실패')), 'generationFailed'],
    ['문자열', () => Promise.resolve('바꿨습니다'), 'malformedResponse'],
    ['빈 질문', () => Promise.resolve({ kind: 'question', text: ' ' }), 'malformedResponse'],
    ['정의에 없는 명령', edit({ type: 'publish' }), 'malformedResponse'],
    ['명령에 없는 속성', edit({ ...max(5), force: true }), 'malformedResponse'],
    ['빈 명령 목록', edit(), 'malformedResponse'],
    ['명령 21개', edit(...many(21, addNote)), 'malformedResponse'],
    ['없는 컴포넌트', edit(remove('q9')), 'commandFailed'],
    ['두 번째 명령의 없는 변수', edit(max(5), { ...max(5), variableId: 'x' }), 'commandFailed'],
    ['이미 있는 ID', edit(addNote('q1')), 'invalidLesson'],
    ['등록하지 않은 종류', edit(add({ type: 'x.y' })), 'invalidLesson'],
    ['평가 정보 없는 문제', edit(add({ ...q1, id: 'q3' })), 'invalidLesson'],
    ['변수 삭제', edit({ type: 'removeVariable', variableId: 'base' }), 'invalidLesson'],
    ['없는 선택지를 정답으로 지정', edit(wrongKey), 'invalidLesson'],
    ['변수 11개', edit(...tooMany), 'limitExceeded'],
    ['현재 값과 같은 값', edit(max(4)), 'noChange'],
])('LEARN-AUTHOR-06 %s은(는) 이유를 알리고 거부한다', async (_name, generate, code) => {
    const result = await propose(generate);
    expect(result).toMatchObject({ ok: false, error: { code } });
    const issues = result.ok ? [] : result.error.issues;
    expect(issues.length).toBeGreaterThan(0);
    for (const { message } of issues) expect(message).not.toBe('');
});

it('LEARN-AUTHOR-06 컴포넌트가 30개이면 받고 31개이면 거부한다', async () => {
    const base = valid({
        ...example,
        components: [...example.components, ...many(24, (id) => note(id.replace('extra', 'old')))],
    });
    expect(await propose(edit(addNote('n1')), '추가', base)).toMatchObject({ ok: true });
    expect(await propose(edit(addNote('n1'), addNote('n2')), '추가', base)).toMatchObject({
        ok: false,
        error: { code: 'limitExceeded', issues: [{ path: ['components'] }] },
    });
});

it('LEARN-AUTHOR-06 실패한 명령의 위치와 생성기의 오류를 알린다', async () => {
    const failed = await propose(edit(max(5), remove('q9')));
    expect(failed).toMatchObject({ error: { issues: [{ path: ['commands', 1] }] } });

    const cause = new Error('연결 실패');
    const onError = vi.fn();
    const rejected = await propose(() => Promise.reject(cause), '추가', lesson, onError);
    expect(onError).toHaveBeenCalledExactlyOnceWith(cause);
    expect(JSON.stringify(rejected)).not.toContain('연결 실패');
});

const { variables, components, assessment } = example;
const [origin] = variables;
const asked = { ...q1, props: { ...q1?.props, question: '새 질문' } };
const hints = ['새 힌트'];

it.each<[EditCommand, object]>([
    [{ type: 'updateLesson', changes: { title: '새 제목' } }, { title: '새 제목' }],
    [{ type: 'addVariable', variable: spare('x') }, { variables: [origin, spare('x')] }],
    [max(5), { variables: [{ ...origin, max: 5 }] }],
    [addNote('n1'), { components: [note('n1'), ...components] }],
    [
        update('q1', { props: { question: '새 질문' } }),
        { components: components.with(3, asked as (typeof components)[number]) },
    ],
    [
        { type: 'moveComponent', componentId: 'q2', after: 'intro' },
        { components: [0, 4, 1, 2, 3].map((index) => components[index]) },
    ],
    [remove('q1'), { components: components.toSpliced(3, 1), assessment: assessment.slice(1) }],
    [
        update('q1', { hints }, 'updateAssessment'),
        { assessment: [{ ...assessment[0], hints }, assessment[1]] },
    ],
])('LEARN-AUTHOR-07 $type은(는) 정해진 부분만 바꾼다', async (command, expected) => {
    expect(await edited(command)).toEqual({ ...example, ...expected });
});

it('LEARN-AUTHOR-07 updateComponent는 연결 전체를, removeVariable은 그 변수만 바꾼다', async () => {
    const growth = { ...spare('growth'), initial: 2, min: 1, max: 3 };
    const rebound = await edited(
        { type: 'addVariable', variable: growth },
        update('control', { bindings: { value: 'growth' } }),
        update('plot', { bindings: { base: 'growth' } }),
        { type: 'removeVariable', variableId: 'base' }
    );
    expect(rebound.variables).toEqual([growth]);
    expect(rebound.components[1]?.bindings).toEqual({ base: 'growth' });
    expect(rebound.components[2]?.bindings).toEqual({ value: 'growth' });
});

it('LEARN-AUTHOR-08 변수 범위의 양 끝에서 계산할 수 없으면 거부한다', async () => {
    const result = await propose(
        edit({ type: 'updateVariable', variableId: 'base', changes: { min: 0 } })
    );
    expect(result).toMatchObject({
        ok: false,
        error: { code: 'invalidLesson', issues: [{ path: ['variables', 0, 'min'] }] },
    });
    expect(JSON.stringify(result)).toContain('지수함수의 밑은 0보다 커야 합니다');
});

const before = q1?.props.options ?? [];
const options = [...before, { id: 'same', text: '변하지 않는다' }];
const down = { key: { correctOptionId: 'down' } };
const order = ['intro', 'plot', 'control', 'q1', 'q2'];
const moved = ['intro', 'q2', 'plot', 'control', 'q1'];
const base = { target: 'variable', id: 'base' };
const question = { target: 'component', id: 'q1', type: 'basic.multipleChoice' };
const whole = { target: 'lesson', id: 'exponential-01' };
const key = ['assessment', 'key', 'correctOptionId'];

it.each<[string, EditCommand, object, object]>([
    ['최댓값', max(5), base, { path: ['max'], before: 4, after: 5 }],
    [
        '정답',
        update('q1', down, 'updateAssessment'),
        question,
        { path: key, before: 'up', after: 'down' },
    ],
    [
        '선택지',
        update('q1', { props: { options } }),
        question,
        { path: ['props', 'options'], before, after: options },
    ],
    [
        '순서',
        { type: 'moveComponent', componentId: 'q2', after: 'intro' },
        whole,
        { path: ['components'], before: order, after: moved },
    ],
    [
        '제목',
        { type: 'updateLesson', changes: { title: '새 제목' } },
        whole,
        { path: ['title'], before: example.title, after: '새 제목' },
    ],
])('LEARN-AUTHOR-09 %s의 변경을 한 항목으로 알린다', async (_name, command, item, field) => {
    const { changes, unchanged } = compareLessons(lesson.definition, await edited(command));
    expect(changes).toEqual([{ ...item, kind: 'changed', fields: [field] }]);
    const changed = new Set(changes.map(({ id }) => id));
    const kept = ['base', ...componentIds(lesson.definition)].filter((id) => !changed.has(id));
    expect(unchanged.map(({ id }) => id)).toEqual(kept);
});

it('LEARN-AUTHOR-09 삭제는 순서 변경으로 보지 않고 같은 수업에는 변경이 없다', async () => {
    const removed = await edited(remove('q1'));
    expect(compareLessons(lesson.definition, removed).changes).toMatchObject([
        { kind: 'removed', target: 'component', id: 'q1' },
    ]);
    expect(compareLessons(removed, lesson.definition).changes).toMatchObject([
        { kind: 'added', target: 'component', id: 'q1' },
    ]);
    const same = compareLessons(lesson.definition, valid(example).definition);
    expect(same.changes).toEqual([]);
    expect(same.unchanged).toHaveLength(6);
});

it.each([
    ['공백 세 개', '   ', 0],
    ['1자', '가', 1],
    ['500자', ` ${'가'.repeat(500)} `, 1],
    ['501자', '가'.repeat(501), 0],
])('LEARN-AUTHOR-16 요청 문장이 %s일 때', async (_name, text, calls) => {
    const generate = vi.fn(edit(max(5)));
    const result = await propose(generate, text);
    expect(generate).toHaveBeenCalledTimes(calls);
    if (calls === 1) {
        expect(result.ok).toBe(true);
        expect(generate).toHaveBeenCalledWith(
            expect.objectContaining({ text: text.trim(), lesson: lesson.definition })
        );
    } else {
        expect(result).toMatchObject({ ok: false, error: { code: 'invalidRequest' } });
    }
});

it('LEARN-AUTHOR-18 서버는 잘못된 제안 요청을 거부한다', async () => {
    const handle = createProposalHandler({
        components: registry,
        generation: scriptedGeneration,
        onError: vi.fn(),
    });
    const send = (body: string, type = 'application/json') =>
        handle(
            new Request('http://studio.test/api/proposals', {
                method: 'POST',
                headers: { 'content-type': type },
                body,
            })
        );

    for (const body of [
        '수업',
        JSON.stringify({ lesson: example }),
        JSON.stringify({ text: ADD_REQUEST, lesson: { ...example, assessment: [] } }),
    ]) {
        const refused = await send(body);
        expect(refused.status).toBe(400);
    }
    const request = JSON.stringify({ text: ADD_REQUEST, lesson: example });
    const plain = await send(request, 'text/plain');
    expect(plain.status).toBe(400);
    const accepted = await send(request, 'application/json; charset=utf-8');
    expect(accepted.status).toBe(200);
    const { kind, lesson: proposed } = (await accepted.json()) as {
        kind: string;
        lesson: AuthorLessonDefinition;
    };
    expect(kind).toBe('proposal');
    expect(proposed.assessment).toHaveLength(3);
});

it('LEARN-AUTHOR-20 생성기에 수업과 사용할 수 있는 컴포넌트의 규격을 전달한다', async () => {
    const generate = vi.fn<GenerationPort['generate']>(edit(max(5)));
    await propose(generate, '고쳐줘');
    const { text, lesson: received, components, limits } = generate.mock.calls[0]![0];
    expect({ text, received, limits }).toEqual({
        text: '고쳐줘',
        received: lesson.definition,
        limits: { commands: 20, components: 30, variables: 10 },
    });
    expect(components.map(({ type, version, bindings }) => [type, version, bindings])).toEqual([
        ['basic.text', 1, []],
        ['basic.slider', 1, ['value']],
        ['basic.multipleChoice', 1, []],
        ['math.functionGraph', 1, ['base']],
        ['math.functionGraph', 2, undefined],
        ['test.failsAtThree', 1, ['value']],
    ]);
    expect(components[1]).toMatchObject({
        description: '연결한 숫자 변수를 바꾸는 조작 장치',
        props: {
            type: 'object',
            properties: { label: { type: 'string', minLength: 1 } },
            required: ['label'],
            additionalProperties: false,
        },
    });
    const json = JSON.stringify(components);
    expect(JSON.parse(json), 'JSON으로 바꾸면 내용이 달라진다').toEqual(components);
});

it('LEARN-AUTHOR-20 문제의 예시는 그 컴포넌트의 검사를 통과한다', () => {
    const definitions = createRegistry([basicPlugin, mathPlugin, geometry]).list();
    const questions = definitions.filter((definition) => definition.describe().example);
    expect(questions.map(({ type }) => type)).toEqual(['basic.multipleChoice', 'geometry.square']);
    for (const definition of questions) {
        const { example: sample } = definition.describe();
        const resolved = definition.resolve(sample?.props);
        if (!resolved.ok) throw new Error(JSON.stringify(resolved.error));
        expect(resolved.value.createGrader?.(sample?.key)).toMatchObject({ ok: true });
    }
});
