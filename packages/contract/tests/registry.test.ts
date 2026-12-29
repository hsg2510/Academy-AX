import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
    CONTRACT_VERSION,
    PluginRegistrationError,
    createRegistry,
    defineComponent,
} from '../src/index.js';
import type { LearningPlugin } from '../src/index.js';

const component = (version: number) =>
    defineComponent({
        type: 'test.note',
        version,
        description: '시험용',
        props: z.strictObject({}),
        bindings: [],
    });
const plugin = (id: string, ...versions: number[]): LearningPlugin => ({
    id,
    contractVersion: CONTRACT_VERSION,
    components: versions.map((version) => component(version)),
});

function failure(plugins: readonly LearningPlugin[]): unknown {
    try {
        createRegistry(plugins);
    } catch (error) {
        return error;
    }
    return undefined;
}

describe('createRegistry', () => {
    it('LEARN-ENGINE-17 빈 목록이면 빈 레지스트리를 만든다', () => {
        const registry = createRegistry([]);
        expect(registry.list()).toEqual([]);
        expect(registry.lookup('test.note', 1)).toEqual({ status: 'unknownType' });
    });

    it('LEARN-ENGINE-17 같은 타입의 두 버전을 각각 조회한다', () => {
        const registry = createRegistry([plugin('a', 1, 2)]);
        for (const version of [1, 2]) {
            expect(registry.lookup('test.note', version)).toMatchObject({
                status: 'found',
                definition: { version },
            });
        }
        expect(registry.lookup('test.note', 3)).toEqual({
            status: 'unsupportedVersion',
            supported: [1, 2],
        });
    });

    it.each([
        ['컴포넌트 중복', [plugin('a', 1), plugin('b', 1)], 'duplicateComponent', 'b'],
        ['플러그인 중복', [plugin('a', 1), plugin('a', 2)], 'duplicatePlugin', 'a'],
        [
            '계약 버전 2',
            [{ ...plugin('a', 1), contractVersion: 2 }],
            'unsupportedContractVersion',
            'a',
        ],
    ])('LEARN-ENGINE-17 충돌을 거부한다: %s', (_name, plugins, code, pluginId) => {
        const error = failure(plugins);
        expect(error).toBeInstanceOf(PluginRegistrationError);
        expect(error).toMatchObject({ issues: [{ code, pluginId }] });
    });

    it('LEARN-ENGINE-17 만든 뒤 원래 목록을 바꿔도 등록 내용은 그대로다', () => {
        const plugins = [plugin('a', 1)];
        const registry = createRegistry(plugins);
        plugins.push(plugin('b', 2));
        expect(registry.list()).toHaveLength(1);
        expect(Object.isFrozen(registry.list())).toBe(true);
    });
});
