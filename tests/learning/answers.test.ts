import { createAnswerClient, createAnswerHandler } from '@learning/answer-http';
import { expect, it } from 'vitest';
import { valid } from './fixture.js';

const handle = createAnswerHandler(valid());

function post(body: string): Request {
    return new Request('http://localhost/api/answers', { method: 'POST', body });
}

const up = { optionId: 'up' };

it.each([
    [JSON.stringify({ componentId: 'q1', answer: up }), 200, { verdict: 'correct' }],
    [
        JSON.stringify({ componentId: 'q1', answer: { optionId: 'down' } }),
        200,
        { verdict: 'incorrect' },
    ],
    [
        JSON.stringify({ componentId: 'q1', answer: { optionId: 'left' } }),
        400,
        { code: 'invalidAnswer' },
    ],
    [JSON.stringify({ componentId: 'plot', answer: up }), 404, { code: 'unknownQuestion' }],
    ['up', 400, { code: 'malformed' }],
    [JSON.stringify({ answer: up }), 400, { code: 'malformed' }],
])('LEARN-PREVIEW-11 본문 %s에는 상태 %d로 응답한다', async (body, status, expected) => {
    const response = await handle(post(body));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual(expected);
});

it('LEARN-PREVIEW-11 브라우저 함수가 보낸 요청을 서버 처리기가 채점한다', async () => {
    const submit = createAnswerClient('http://localhost/api/answers', (input, init) =>
        handle(new Request(input, init))
    );
    expect(await submit('q1', up)).toEqual({ ok: true, value: { verdict: 'correct' } });
    expect(await submit('q9', up)).toEqual({ ok: false, error: { code: 'rejected' } });
});

const correct = { ok: true, value: { verdict: 'correct' } };
const rejected = { ok: false, error: { code: 'rejected' } };
const unavailable = { ok: false, error: { code: 'unavailable' } };

it.each([
    [200, '{"verdict":"correct"}', correct],
    [400, '{"code":"malformed"}', rejected],
    [404, '{"code":"unknownQuestion"}', rejected],
    [500, '', unavailable],
    [200, '<html>', unavailable],
])('LEARN-PREVIEW-23 상태 %d과 본문 %s를 구분한다', async (status, body, expected) => {
    const submit = createAnswerClient('/api/answers', () =>
        Promise.resolve(new Response(body, { status }))
    );
    expect(await submit('q1', up)).toEqual(expected);
});

it('LEARN-PREVIEW-23 연결하지 못하면 다시 시도할 수 있는 실패다', async () => {
    const submit = createAnswerClient('/api/answers', () =>
        Promise.reject(new TypeError('fetch failed'))
    );
    expect(await submit('q1', up)).toEqual(unavailable);
});
