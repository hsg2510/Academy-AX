// @vitest-environment jsdom
import { basicPlugin } from '@learning/components-basic';
import { basicViews } from '@learning/components-basic/react';
import { mathPlugin } from '@learning/components-math';
import { mathViews } from '@learning/components-math/react';
import { createRegistry, validateLesson } from '@learning/contract';
import type { ComponentRegistry, Grade } from '@learning/contract';
import {
    LearningView,
    createViewRegistry,
    defineView,
    openLessonSession,
} from '@learning/renderer-react';
import type {
    ComponentView,
    LessonSession,
    SubmissionOutcome,
    SubmitAnswer,
} from '@learning/renderer-react';
import { gradeAnswer } from '@learning/runtime';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { z } from 'zod';
import example from '../../contents/exponential-01.json' with { type: 'json' };
import { failingNode, failingPlugin, start, valid } from './fixture.js';
import { geometryViews } from './geometry-view.js';
import { geometry, squareLesson } from './geometry.js';

const components = createRegistry([basicPlugin, mathPlugin, failingPlugin]);
const failingView = defineView({
    type: 'test.failsAtThree',
    version: 1,
    props: z.strictObject({}),
    bindings: ['value'],
    observation: z.number(),
    View: () => <p>시험용</p>,
});
const views = [...basicViews, ...mathViews, failingView];

afterEach(cleanup);

/** 앱이 고른 컴포넌트와 화면 */
interface Assembly {
    readonly components: ComponentRegistry;
    readonly views: readonly ComponentView[];
}

const EXAMPLE_ASSEMBLY: Assembly = { components, views };

function open(
    lesson: object = example,
    using: Assembly = EXAMPLE_ASSEMBLY,
    onError: (error: unknown) => void = unexpected
): LessonSession {
    const author = valid(lesson, using.components);
    const sent = JSON.stringify(author.toLearner().definition);
    const opened = openLessonSession(JSON.parse(sent), {
        components: using.components,
        views: createViewRegistry(using.views),
        onError,
    });
    if (!opened.ok) throw new Error(JSON.stringify(opened.error));
    return opened.value;
}

function unexpected(error: unknown): void {
    expect.soft(error, '예상하지 못한 오류').toBeUndefined();
}

/** 앱의 서버 대신 같은 채점 함수를 바로 호출한다. */
function gradeWith(lesson: object, using = components): SubmitAnswer {
    const author = valid(lesson, using);
    return (componentId, answer) => {
        const graded = gradeAnswer(author, componentId, answer);
        return Promise.resolve(graded.ok ? graded : { ok: false, error: { code: 'rejected' } });
    };
}

function show(session = open(), submitAnswer = gradeWith(example)) {
    const { container, rerender } = render(
        <LearningView session={session} submitAnswer={submitAnswer} />
    );
    return { screen: controls(container), container, rerender };
}

function controls(container: HTMLElement) {
    const ui = within(container);
    /** 첫 번째 객관식. 객관식이 없는 수업에서는 화면 전체에서 찾는다. */
    const question = () => {
        const [first] = ui.queryAllByRole('group');
        return first ? within(first) : ui;
    };
    return {
        ui,
        slider: () => ui.getByRole<HTMLInputElement>('slider', { name: '밑' }),
        slide: (value: number) => {
            fireEvent.change(ui.getByRole('slider', { name: '밑' }), {
                target: { value: String(value) },
            });
        },
        option: (name: string) => question().getByRole<HTMLInputElement>('radio', { name }),
        submit: () => question().getByRole<HTMLButtonElement>('button', { name: '답 제출' }),
        /** 표가 가진 반올림 전의 y */
        observed: () =>
            [...container.querySelectorAll('td data')].map((cell) =>
                Number(cell.getAttribute('value'))
            ),
    };
}

/** 채점 함수가 끝나는 시점을 테스트가 정한다. */
function pendingGrade() {
    const { promise, resolve } = Promise.withResolvers<SubmissionOutcome>();
    const submitAnswer = vi.fn<SubmitAnswer>(() => promise);
    const finish = (outcome: SubmissionOutcome) =>
        act(async () => {
            resolve(outcome);
            await promise;
        });
    return { submitAnswer, finish };
}

const correct: Grade = { verdict: 'correct' };

it('LEARN-PREVIEW-03 한 페이지에서 두 번 실행한 수업은 변수와 답을 공유하지 않는다', () => {
    const submitAnswer = gradeWith(example);
    const { getByTestId } = render(
        <>
            <div data-testid="first">
                <LearningView session={open()} submitAnswer={submitAnswer} />
            </div>
            <div data-testid="second">
                <LearningView session={open()} submitAnswer={submitAnswer} />
            </div>
        </>
    );
    const first = controls(getByTestId('first'));
    const second = controls(getByTestId('second'));
    first.slide(3);
    fireEvent.click(first.option('증가한다'));

    expect(first.observed()).toEqual([1 / 3, 9]);
    expect(first.option('증가한다').checked).toBe(true);
    expect(second.slider().value).toBe('2');
    expect(second.observed()).toEqual([0.5, 4]);
    expect(second.option('증가한다').checked).toBe(false);
});

it('LEARN-PREVIEW-04 새로 실행한 수업에는 이전 답과 늦게 온 판정이 남지 않는다', async () => {
    const { submitAnswer, finish } = pendingGrade();
    const { screen, rerender } = show(open(), submitAnswer);
    screen.slide(3);
    fireEvent.click(screen.option('증가한다'));
    fireEvent.click(screen.submit());

    rerender(<LearningView session={open()} submitAnswer={submitAnswer} />);
    await finish({ ok: true, value: correct });
    expect(screen.slider().value).toBe('2');
    expect(screen.option('증가한다').checked).toBe(false);
    expect(screen.ui.queryByText('정답입니다')).toBeNull();
});

it('LEARN-PREVIEW-06 답을 고르지 않으면 제출할 수 없다', () => {
    const { screen } = show();
    expect(screen.submit().disabled).toBe(true);
    fireEvent.click(screen.option('감소한다'));
    expect(screen.submit().disabled).toBe(false);
});

it('LEARN-PREVIEW-07 채점하는 동안 답을 바꾸거나 다시 제출할 수 없다', async () => {
    const { submitAnswer, finish } = pendingGrade();
    const { screen } = show(open(), submitAnswer);
    fireEvent.click(screen.option('증가한다'));
    fireEvent.click(screen.submit());
    expect(screen.ui.getByText('채점하고 있습니다')).toBeTruthy();
    expect(screen.submit().getAttribute('aria-disabled')).toBe('true');

    fireEvent.click(screen.submit());
    fireEvent.click(screen.option('감소한다'));
    expect(submitAnswer).toHaveBeenCalledTimes(1);
    expect(screen.option('증가한다').checked).toBe(true);

    await finish({ ok: true, value: correct });
    expect(screen.ui.getByText('정답입니다')).toBeTruthy();
});

it('LEARN-PREVIEW-08 채점에 실패하면 고른 답을 유지하고 다시 제출할 수 있다', async () => {
    const submitAnswer = vi
        .fn<SubmitAnswer>()
        .mockResolvedValueOnce({ ok: false, error: { code: 'unavailable' } })
        .mockResolvedValueOnce({ ok: true, value: correct });
    const { screen } = show(open(), submitAnswer);
    fireEvent.click(screen.option('증가한다'));
    fireEvent.click(screen.submit());
    await screen.ui.findByText('채점하지 못했습니다. 다시 제출해 주세요.');
    expect(screen.ui.queryByText('오답입니다')).toBeNull();
    expect(screen.option('증가한다').checked).toBe(true);

    fireEvent.click(screen.submit());
    await screen.ui.findByText('정답입니다');
});

it('LEARN-PREVIEW-08 채점 함수가 예외를 던져도 화면이 멈추지 않는다', async () => {
    const onError = vi.fn();
    const cause = new Error('연결 끊김');
    const session = open(example, undefined, onError);
    const { screen } = show(session, () => Promise.reject(cause));
    fireEvent.click(screen.option('증가한다'));
    fireEvent.click(screen.submit());
    await screen.ui.findByText('채점하지 못했습니다. 다시 제출해 주세요.');
    expect(onError).toHaveBeenCalledExactlyOnceWith(cause);
});

it('LEARN-PREVIEW-09 판정을 본 뒤 다른 답을 고르면 이전 판정이 사라진다', async () => {
    const { screen } = show();
    fireEvent.click(screen.option('감소한다'));
    fireEvent.click(screen.submit());
    await screen.ui.findByText('오답입니다');
    fireEvent.click(screen.option('증가한다'));
    expect(screen.ui.queryByText('오답입니다')).toBeNull();
});

it('LEARN-PREVIEW-22 서버가 거부한 답은 오답으로 표시하지 않는다', async () => {
    const { screen } = show(open(), () =>
        Promise.resolve({ ok: false, error: { code: 'rejected' } })
    );
    fireEvent.click(screen.option('증가한다'));
    fireEvent.click(screen.submit());
    await screen.ui.findByText('이 답은 채점할 수 없습니다. 답을 확인해 주세요.');
    expect(screen.ui.queryByText('오답입니다')).toBeNull();
});

it('LEARN-PREVIEW-12 화면이 없는 컴포넌트가 있으면 위치를 알리고 수업을 열지 않는다', () => {
    const lesson = validateLesson(components, example);
    if (!lesson.ok) throw new Error('예시 수업이 잘못됐다');
    const opened = openLessonSession(lesson.value.toLearner().definition, {
        components,
        views: createViewRegistry(basicViews),
        onError: unexpected,
    });
    expect(opened).toMatchObject({
        ok: false,
        error: [{ code: 'missingView', path: ['components', 1] }],
    });
});

it('LEARN-PREVIEW-12 화면이 기대하는 연결이 수업에 없으면 열지 않는다', () => {
    const wrong = defineView({
        type: 'basic.slider',
        version: 1,
        props: z.strictObject({ label: z.string() }),
        bindings: ['speed'],
        observation: z.undefined(),
        View: () => <p>시험용</p>,
    });
    const opened = openLessonSession(valid(example).toLearner().definition, {
        components,
        views: createViewRegistry([...views.filter(({ type }) => type !== wrong.type), wrong]),
        onError: unexpected,
    });
    expect(opened).toMatchObject({
        ok: false,
        error: [{ code: 'incompatibleView', path: ['components', 2] }],
    });
});

it('LEARN-PREVIEW-13 같은 컴포넌트의 화면을 두 번 등록하면 거부한다', () => {
    expect(() => createViewRegistry([...basicViews, ...basicViews])).toThrow('basic.text@1');
});

it('LEARN-PREVIEW-14 엔진이 변경을 거부하면 이유를 보여 주고 이전 값을 유지한다', () => {
    const onError = vi.fn();
    const lesson = { ...example, components: [...example.components, failingNode] };
    const { screen } = show(open(lesson, undefined, onError), gradeWith(lesson));
    screen.slide(3);
    expect(screen.ui.getByRole('alert').textContent).toContain('값을 바꾸지 못했습니다');
    expect(screen.slider().value).toBe('2');
    expect(screen.observed()).toEqual([0.5, 4]);
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('3은 계산할 수 없다'));

    screen.slide(2.5);
    expect(screen.ui.queryByRole('alert')).toBeNull();
    expect(screen.slider().value).toBe('2.5');
});

it('LEARN-PREVIEW-15 모든 단계에서 화면의 값이 엔진의 값과 같다', () => {
    const { screen } = show();
    const engine = start(valid(example));
    // 2에서 시작하므로 다른 값부터 바꿔야 모든 단계에서 변경이 일어난다.
    const bases = Array.from({ length: 29 }, (_, index) => Number((1.2 + index * 0.1).toFixed(1)));
    expect(bases.at(-1)).toBe(4);
    for (const value of bases) {
        screen.slide(value);
        engine.dispatch({ type: 'setVariable', variableId: 'base', value });
        const { points } = engine.snapshot().observations['plot'] as { points: { y: number }[] };
        expect(engine.snapshot().variables['base']).toBe(value);
        expect(screen.slider().value).toBe(String(value));
        expect(screen.observed()).toEqual(points.map(({ y }) => y));
    }
});

it('LEARN-PREVIEW-19 새 교과의 화면을 등록만으로 표시하고 채점한다', async () => {
    const registry = createRegistry([geometry, basicPlugin]);
    const session = open(squareLesson, {
        components: registry,
        views: [...geometryViews, ...basicViews],
    });
    const { screen } = show(session, gradeWith(squareLesson, registry));
    expect(screen.ui.getByText('넓이 9')).toBeTruthy();
    fireEvent.change(screen.ui.getByRole('slider', { name: '한 변' }), { target: { value: '4' } });
    expect(screen.ui.getByText('넓이 16')).toBeTruthy();
    fireEvent.change(screen.ui.getByRole('spinbutton'), { target: { value: '16' } });
    fireEvent.click(screen.submit());
    await screen.ui.findByText('정답입니다');
});
