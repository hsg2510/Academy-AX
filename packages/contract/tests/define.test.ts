import { expect, it } from 'vitest';
import { z } from 'zod';
import { defineComponent } from '../src/index.js';
import type { ComponentDefinition, JsonValue, ResolvedComponent } from '../src/index.js';

function resolve(definition: ComponentDefinition): ResolvedComponent {
    const result = definition.resolve({});
    if (!result.ok) throw new Error(JSON.stringify(result.error));
    return result.value;
}
const observing = (derive: () => JsonValue) =>
    resolve(
        defineComponent({
            type: 'test.value',
            version: 1,
            description: '시험용',
            props: z.strictObject({}),
            bindings: [],
            derive,
        })
    );

it('LEARN-ENGINE-01 계산과 채점이 없는 컴포넌트는 해당 기능을 노출하지 않는다', () => {
    const plain = resolve(
        defineComponent({
            type: 'test.plain',
            version: 1,
            description: '시험용',
            props: z.strictObject({}),
            bindings: [],
        })
    );
    expect(Object.keys(plain)).toEqual(['bindings']);
});

it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'LEARN-ENGINE-11 JSON으로 나타낼 수 없는 관찰값을 실패로 바꾼다: %s',
    (value) => {
        const result = observing(() => ({ value })).derive?.(() => 0);
        expect(result).toHaveProperty('ok', false);
        expect(result).toHaveProperty('error', expect.any(Error));
    }
);

it('LEARN-ENGINE-11 컴포넌트가 던진 값을 Error로 반환한다', () => {
    const failing = observing(() => {
        // eslint-disable-next-line @typescript-eslint/only-throw-error -- 외부 플러그인의 잘못된 예외를 재현한다.
        throw '문자열 예외';
    });
    expect(failing.derive?.(() => 0)).toEqual({ ok: false, error: new Error('문자열 예외') });
});

it('LEARN-ENGINE-02 관찰값을 받은 쪽에서 바꿀 수 없다', () => {
    const result = observing(() => ({ points: [1] })).derive?.(() => 0);
    expect(result?.ok === true && Object.isFrozen(result.value)).toBe(true);
});
