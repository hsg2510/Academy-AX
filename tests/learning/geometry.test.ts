import { basicPlugin } from '@learning/components-basic';
import { createRegistry } from '@learning/contract';
import { gradeAnswer } from '@learning/runtime';
import { expect, it } from 'vitest';
import { start, valid } from './fixture.js';
import { geometry, squareLesson } from './geometry.js';

it('LEARN-ENGINE-19 새 교과 플러그인을 등록만으로 실행하고 채점한다', () => {
    const lesson = valid(squareLesson, createRegistry([geometry, basicPlugin]));
    const runtime = start(lesson);
    expect(runtime.snapshot().observations).toEqual({ square: { area: 9 } });
    runtime.dispatch({ type: 'setVariable', variableId: 'length', value: 4 });
    expect(runtime.snapshot().observations).toEqual({ square: { area: 16 } });
    expect(gradeAnswer(lesson, 'square', { area: 16 })).toEqual({
        ok: true,
        value: { verdict: 'correct' },
    });
});
