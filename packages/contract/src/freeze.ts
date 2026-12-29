/** JSON 데이터의 모든 단계를 변경할 수 없게 만든다. */
export function deepFreeze<T>(value: T): T {
    if (typeof value === 'object' && value !== null) {
        for (const child of Object.values(value)) deepFreeze<unknown>(child);
        Object.freeze(value);
    }
    return value;
}
