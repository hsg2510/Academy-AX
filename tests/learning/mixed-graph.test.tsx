// @vitest-environment jsdom
import { basicPlugin } from '@learning/components-basic';
import { basicViews } from '@learning/components-basic/react';
import { mathPlugin } from '@learning/components-math';
import { mathViews } from '@learning/components-math/react';
import { createRegistry, validateLesson } from '@learning/contract';
import { LearningView, createViewRegistry, openLessonSession } from '@learning/renderer-react';
import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import mixed from '../../contents/mixed-functions-01.json' with { type: 'json' };
import { change, problems, start, valid } from './fixture.js';

const components = createRegistry([basicPlugin, mathPlugin]);
const views = createViewRegistry([...basicViews, ...mathViews]);
const PLOT = ['components', 1];

afterEach(cleanup);

function edit(path: readonly (string | number)[], value?: unknown, lesson?: object): object {
    return change(path, value, lesson ?? structuredClone(mixed));
}

function show(lesson: object = mixed) {
    const definition = valid(lesson, components).toLearner().definition;
    const opened = openLessonSession(structuredClone(definition), {
        components,
        views,
        onError: (error) => {
            expect.soft(error, '예상하지 못한 오류').toBeUndefined();
        },
    });
    if (!opened.ok) throw new Error(JSON.stringify(opened.error));
    const { container } = render(
        <LearningView
            session={opened.value}
            submitAnswer={() => Promise.reject(new Error('제출하지 않는다'))}
        />
    );
    return { container, ui: within(container) };
}

/** ‘관찰값’ 표의 반올림 전 값. 관찰할 x마다 한 줄이다. */
function tableValues(table: HTMLElement): number[][] {
    return within(table)
        .getAllByRole('row')
        .slice(1)
        .map((row) => [...row.querySelectorAll('data')].map(({ value }) => Number(value)));
}

function observedValues(observation: unknown): number[][] {
    const { functions } = observation as { functions: { points: { y: number }[] }[] };
    return [0, 1, 2].map((row) => functions.map(({ points }) => points[row]!.y));
}

it('LEARN-GRAPH-04 변수를 바꾸는 모든 단계에서 표의 값이 엔진의 값과 같다', () => {
    const { ui } = show();
    const runtime = start(valid(mixed, components));
    let checked = 0;
    for (const [index, { id, min, max, step }] of mixed.variables.entries()) {
        const slider = ui.getAllByRole('slider')[index]!;
        const count = Math.round((max - min) / step);
        for (let level = 0; level <= count; level += 1) {
            const value = min + level * step;
            fireEvent.change(slider, { target: { value: String(value) } });
            expect(runtime.dispatch({ type: 'setVariable', variableId: id, value }).ok).toBe(true);
            expect(tableValues(ui.getByRole('table'))).toEqual(
                observedValues(runtime.snapshot().observations['plot'])
            );
            checked += 1;
        }
    }
    expect(checked).toBe(20);
});

it('LEARN-GRAPH-05 두 함수의 계수를 변수 하나로 함께 바꾼다', () => {
    const functions = [
        { family: 'linear', a: 'shared', b: 0 },
        { family: 'quadratic', a: 'shared', b: 0, c: 0 },
    ];
    const bindings = { shared: 'square-factor' };
    const lesson = edit(
        [...PLOT, 'bindings'],
        bindings,
        edit([...PLOT, 'props', 'functions'], functions)
    );
    const runtime = start(valid(lesson, components));
    const atThree = () => observedValues(runtime.snapshot().observations['plot'])[2];
    expect(atThree()).toEqual([3, 9]);
    runtime.dispatch({ type: 'setVariable', variableId: 'square-factor', value: 2 });
    expect(atThree()).toEqual([6, 18]);
});

const fixed = { family: 'linear', a: 1, b: 0 };
const zeroBase = { id: 'growth-base', type: 'number', initial: 0, min: 0, max: 2, step: 0.1 };

it.each([
    [
        '함수가 없음',
        edit([...PLOT, 'props', 'functions'], [], edit([...PLOT, 'bindings'], {})),
        'components.1.props.functions invalidProps',
    ],
    [
        '함수 다섯 개',
        edit(
            [...PLOT, 'props', 'functions'],
            Array.from({ length: 5 }, () => fixed)
        ),
        'components.1.props.functions invalidProps',
    ],
    [
        '모르는 함수',
        edit([...PLOT, 'props', 'functions', 0, 'family'], 'cubic'),
        'components.1.props.functions.0.family invalidProps',
    ],
    [
        '계수 누락',
        edit([...PLOT, 'props', 'functions', 0, 'b']),
        'components.1.props.functions.0.b invalidProps',
    ],
    [
        '고정한 밑 0',
        edit([...PLOT, 'props', 'functions', 2, 'base'], 0),
        'components.1.props.functions.2.base invalidProps',
    ],
    [
        '관찰할 x가 없음',
        edit([...PLOT, 'props', 'probes'], []),
        'components.1.props.probes invalidProps',
    ],
    [
        '연결 누락',
        edit([...PLOT, 'bindings', 'slope']),
        'components.1.bindings.slope missingBinding',
    ],
    [
        '목록에 없는 연결',
        edit([...PLOT, 'bindings', 'rate'], 'growth-base'),
        'components.1.bindings.rate unknownBinding',
    ],
    ['초깃값이 0인 밑', edit(['variables', 2], zeroBase), 'components.1 derivationFailed'],
])('LEARN-GRAPH-06 그릴 수 없는 함수 목록을 거부한다: %s', (_name, lesson, expected) => {
    expect(problems(validateLesson(components, lesson))).toEqual([expected]);
});

it('LEARN-GRAPH-09 함수마다 선, 관찰점, 함수식, 표의 열 제목이 같은 색 번호를 쓴다', () => {
    const { container, ui } = show();
    const seriesOf = (selector: string) =>
        [...container.querySelectorAll(selector)].map(
            (element) => element.closest<SVGElement>('[data-series]')?.dataset['series']
        );
    expect(seriesOf('.learning-curve')).toEqual(['1', '2', '3']);
    expect(seriesOf('.learning-formula')).toEqual(['1', '2', '3']);
    expect(seriesOf('.learning-dot')).toEqual(['1', '1', '1', '2', '2', '2', '3', '3', '3']);
    const headers = ui.getAllByRole('columnheader');
    expect(headers.map(({ textContent }) => textContent)).toEqual([
        'x',
        'y = x + 1',
        'y = x2',
        'y = 2x',
    ]);
    expect(headers.map((header) => header.dataset['series'])).toEqual([undefined, '1', '2', '3']);
});

it('LEARN-GRAPH-10 버전 1과 버전 2의 그래프를 한 수업에서 함께 쓴다', () => {
    const old = {
        id: 'old-plot',
        type: 'math.functionGraph',
        version: 1,
        props: { family: 'exponential', probes: [2] },
        bindings: { base: 'growth-base' },
    };
    const wider = { id: 'growth-base', type: 'number', initial: 2, min: 1, max: 4, step: 0.5 };
    const nodes = [...mixed.components, old];
    const { ui } = show(edit(['variables', 2], wider, edit(['components'], nodes)));
    fireEvent.change(ui.getByRole('slider', { name: '지수함수의 밑' }), { target: { value: '3' } });

    const [current, previous] = ui.getAllByRole('table').map((table) => tableValues(table));
    expect(current?.[1]?.[2]).toBe(9);
    expect(previous).toEqual([[9]]);
    ui.getByRole('img', { name: '밑이 3인 지수함수의 그래프' });
});

it('LEARN-GRAPH-11 그래프의 설명이 모든 함수를 순서대로 읽는다', () => {
    const { ui } = show();
    ui.getByRole('img', {
        name: '일차함수, 이차함수, 지수함수의 그래프',
        description: 'y는 x 더하기 1, y는 x의 제곱, y는 2의 x제곱',
    });
});
