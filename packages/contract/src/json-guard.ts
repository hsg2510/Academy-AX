import type { PropertyIssue } from './component.js';

/** 수업에 필요한 깊이보다 충분히 크고, 재귀 검사가 스택을 넘지 않는 깊이 */
const MAX_DEPTH = 100;

/**
 * 스키마로 검사하기 전에 재귀 처리를 할 수 없는 값을 찾는다.
 * 깊이 단위로 반복하므로 순환하는 값도 최대 깊이에서 멈춘다.
 *
 * @returns 발견한 문제. 스키마로 검사해도 되는 값이면 빈 목록
 */
export function findUnsafeStructure(input: unknown): PropertyIssue[] {
    // 같은 깊이의 같은 객체는 한 번만 검사해 공유 참조가 많아도 검사량이 폭증하지 않는다.
    if (!isObject(input)) return [];
    let level = new Map<object, PropertyIssue['path']>([[input, []]]);

    for (let depth = 0; level.size > 0; depth += 1) {
        if (depth > MAX_DEPTH) {
            return [
                { path: [], message: `값의 깊이는 ${String(MAX_DEPTH)}단계를 넘을 수 없습니다.` },
            ];
        }
        const next = new Map<object, PropertyIssue['path']>();
        for (const [value, path] of level) {
            // Zod는 이 속성을 알리지 않고 버린다.
            if (Object.hasOwn(value, '__proto__')) {
                return [
                    {
                        path: [...path, '__proto__'],
                        message: '허용하지 않은 속성입니다: __proto__',
                    },
                ];
            }
            collectChildren(value, path, next);
        }
        level = next;
    }
    return [];
}

function collectChildren(
    value: object,
    path: PropertyIssue['path'],
    next: Map<object, PropertyIssue['path']>
): void {
    for (const [key, child] of Object.entries(value)) {
        if (isObject(child)) {
            next.set(child, [...path, Array.isArray(value) ? Number(key) : key]);
        }
    }
}

function isObject(value: unknown): value is object {
    return typeof value === 'object' && value !== null;
}
