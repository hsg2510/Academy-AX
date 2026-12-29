import type { LearningRuntime } from '@learning/runtime';
import { describe, expect, it, vi } from 'vitest';
import { change, failingNode, start, valid } from './fixture.js';

const setBase = (runtime: LearningRuntime, value: number) =>
    runtime.dispatch({ type: 'setVariable', variableId: 'base', value });

const points = (atMinusOne: number, atTwo: number) => ({
    points: [
        { x: -1, y: atMinusOne },
        { x: 2, y: atTwo },
    ],
});

describe('수업 실행', () => {
    it('LEARN-ENGINE-01 검증한 수업의 초깃값과 관찰값을 읽는다', () => {
        const { variables, observations } = start().snapshot();
        expect(variables).toEqual({ base: 2 });
        expect(observations).toEqual({ plot: points(0.5, 4) });
    });

    it('LEARN-ENGINE-02 변수를 바꾸면 관찰값만 새로 계산하고 원본과 이전 상태는 유지한다', () => {
        const lesson = valid();
        const runtime = start(lesson);
        const before = runtime.snapshot();
        const result = setBase(runtime, 3);
        expect(result).toEqual({
            ok: true,
            value: { changed: true, snapshot: runtime.snapshot() },
        });
        expect(runtime.snapshot().observations).toEqual({ plot: points(1 / 3, 9) });
        expect(lesson.definition.variables[0]?.initial).toBe(2);
        expect(before.variables).toEqual({ base: 2 });
        expect(before.observations).toEqual({ plot: points(0.5, 4) });
    });

    it.each([
        ['최솟값', 1.2, 1.2],
        ['최댓값', 4, 4],
        ['오차가 있는 3', 1.2 + 1.8 + 4e-16, 3],
    ])('LEARN-ENGINE-03 허용한 값을 반영한다: %s', (_name, value, expected) => {
        const runtime = start();
        expect(setBase(runtime, value).ok).toBe(true);
        expect(runtime.snapshot().variables).toEqual({ base: expected });
    });

    it.each([
        ['base', 1.1, 'outOfRange'],
        ['base', 4.1, 'outOfRange'],
        ['base', 3.04, 'offStep'],
        ['base', Number.NaN, 'notFinite'],
        ['base', Number.POSITIVE_INFINITY, 'notFinite'],
        ['rate', 2, 'unknownVariable'],
    ])('LEARN-ENGINE-03 허용하지 않는 값을 거부한다: %s = %s', (variableId, value, code) => {
        const runtime = start();
        const before = runtime.snapshot();
        const result = runtime.dispatch({ type: 'setVariable', variableId, value });
        expect(result).toEqual({ ok: false, error: { code, variableId } });
        expect(runtime.snapshot()).toBe(before);
    });

    it('LEARN-ENGINE-04 같은 값을 요청하면 변경으로 알리지 않는다', () => {
        const runtime = start();
        const listener = vi.fn();
        runtime.subscribe(listener);
        const before = runtime.snapshot();
        expect(setBase(runtime, 2)).toEqual({
            ok: true,
            value: { changed: false, snapshot: before },
        });
        expect(runtime.snapshot()).toBe(before);
        expect(listener).not.toHaveBeenCalled();
    });

    it('LEARN-ENGINE-04 계산 오차가 있는 초깃값과 최댓값을 정리한 뒤 실행한다', () => {
        const input = change(
            ['variables', 0, 'max'],
            3.999_999_95,
            change(['variables', 0, 'initial'], 3.000_000_000_000_000_4)
        );
        const lesson = valid(input);
        expect(lesson.definition.variables[0]).toMatchObject({ initial: 3, max: 4 });
        expect(setBase(start(lesson), 3)).toMatchObject({ ok: true, value: { changed: false } });
    });

    it('LEARN-ENGINE-05 초기화하면 초깃값으로 돌아가고 상태 번호는 커진다', () => {
        const runtime = start();
        setBase(runtime, 3);
        const { version } = runtime.snapshot();
        runtime.dispatch({ type: 'reset' });
        expect(runtime.snapshot()).toEqual({
            version: version + 1,
            variables: { base: 2 },
            observations: { plot: points(0.5, 4) },
        });
    });

    it('LEARN-ENGINE-06 같은 수업의 두 실행은 상태를 공유하지 않는다', () => {
        const lesson = valid();
        const [first, second] = [start(lesson), start(lesson)];
        const listener = vi.fn();
        second.subscribe(listener);
        setBase(first, 3);
        expect(second.snapshot().variables).toEqual({ base: 2 });
        expect(listener).not.toHaveBeenCalled();
    });

    it('LEARN-ENGINE-11 계산이 실패하면 변경 전체를 취소한다', () => {
        const runtime = start(valid(change(['components', 3], failingNode)));
        const before = runtime.snapshot();
        expect(setBase(runtime, 3)).toMatchObject({
            ok: false,
            error: {
                code: 'derivationFailed',
                componentId: 'broken',
                cause: new Error('3은 계산할 수 없다'),
            },
        });
        expect(runtime.snapshot()).toBe(before);
    });
});

const fail = (): never => {
    throw new Error('기록 실패');
};

describe('변경 알림', () => {
    it('LEARN-ENGINE-07 바뀔 때마다 한 번 알리고 해제한 뒤에는 알리지 않는다', () => {
        const runtime = start();
        const seen: unknown[] = [];
        const unsubscribe = runtime.subscribe(() => {
            seen.push(runtime.snapshot().variables['base']);
        });
        setBase(runtime, 3);
        unsubscribe();
        setBase(runtime, 4);
        expect(seen).toEqual([3]);
    });

    it('LEARN-ENGINE-07 같은 함수를 두 번 구독하면 각각 해제한다', () => {
        const runtime = start();
        const listener = vi.fn();
        const unsubscribe = runtime.subscribe(listener);
        runtime.subscribe(listener);
        unsubscribe();
        unsubscribe();
        setBase(runtime, 3);
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('LEARN-ENGINE-08 구독자의 실패는 상태와 다른 구독자에게 영향을 주지 않는다', () => {
        const onListenerError = vi.fn();
        const runtime = start(valid(), onListenerError);
        const failure = new Error('화면 오류');
        const listener = vi.fn();
        runtime.subscribe(() => {
            throw failure;
        });
        runtime.subscribe(listener);
        expect(setBase(runtime, 3).ok).toBe(true);
        expect(runtime.snapshot().variables).toEqual({ base: 3 });
        expect(listener).toHaveBeenCalledTimes(1);
        expect(onListenerError.mock.calls).toEqual([[failure]]);
    });

    it('LEARN-ENGINE-07 알림 도중 다시 구독해도 같은 변경을 반복해서 알리지 않는다', () => {
        const runtime = start();
        let calls = 0;
        let unsubscribe: (() => void) | undefined;
        const listener = (): void => {
            calls += 1;
            unsubscribe?.();
            // 반복이 멈추지 않는 구현에서도 테스트가 끝나도록 횟수를 제한한다.
            if (calls < 10) unsubscribe = runtime.subscribe(listener);
        };
        unsubscribe = runtime.subscribe(listener);
        setBase(runtime, 3);
        expect(calls).toBe(1);
        setBase(runtime, 4);
        expect(calls).toBe(2);
    });

    it('LEARN-ENGINE-08 오류를 기록하는 함수가 실패해도 나머지 구독자에게 알린다', () => {
        const runtime = start(valid(), fail);
        const listener = vi.fn();
        runtime.subscribe(fail);
        runtime.subscribe(listener);
        expect(setBase(runtime, 3)).toMatchObject({ ok: true, value: { changed: true } });
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it('LEARN-ENGINE-09 알리는 동안 들어온 변경을 거부하고 이후에는 다시 받는다', () => {
        const runtime = start();
        const nested: unknown[] = [];
        const unsubscribe = runtime.subscribe(() => {
            nested.push(setBase(runtime, 4));
        });
        setBase(runtime, 3);
        expect(nested).toEqual([{ ok: false, error: { code: 'busy' } }]);
        expect(runtime.snapshot().variables).toEqual({ base: 3 });
        unsubscribe();
        expect(setBase(runtime, 4).ok).toBe(true);
    });

    it('LEARN-ENGINE-10 종료하면 변경을 거부하고 마지막 상태를 유지한다', () => {
        const runtime = start();
        setBase(runtime, 3);
        const listener = vi.fn();
        runtime.subscribe(listener);
        runtime.dispose();
        expect(setBase(runtime, 4)).toEqual({ ok: false, error: { code: 'disposed' } });
        expect(runtime.snapshot().variables).toEqual({ base: 3 });
        expect(listener).not.toHaveBeenCalled();
    });

    it('LEARN-ENGINE-10 알림 도중 종료하면 남은 구독자를 호출하지 않는다', () => {
        const runtime = start();
        const listener = vi.fn();
        runtime.subscribe(() => {
            runtime.dispose();
        });
        runtime.subscribe(listener);
        expect(setBase(runtime, 3).ok).toBe(true);
        expect(listener).not.toHaveBeenCalled();
        expect(setBase(runtime, 4)).toEqual({ ok: false, error: { code: 'disposed' } });
    });
});
