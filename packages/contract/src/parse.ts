import type { ZodError, ZodType } from 'zod';
import { ko } from 'zod/locales';
import type { PropertyIssue, Result } from './component.js';
import { findUnsafeStructure } from './json-guard.js';

const { localeError } = ko();

/**
 * 외부 값을 스키마로 검사하고 Zod에 의존하지 않는 결과로 바꾼다.
 * 순환하거나 지나치게 깊은 값은 스키마를 적용하기 전에 거부한다.
 */
export function parse<T>(schema: ZodType<T>, input: unknown): Result<T, readonly PropertyIssue[]> {
    const unsafe = findUnsafeStructure(input);
    if (unsafe.length > 0) return { ok: false, error: unsafe };

    const parsed = schema.safeParse(input, { error: localeError });
    return parsed.success
        ? { ok: true, value: parsed.data }
        : { ok: false, error: toPropertyIssues(parsed.error) };
}

function toPropertyIssues(error: ZodError): PropertyIssue[] {
    return error.issues.flatMap((issue) => {
        const path = issue.path.map((part) => (typeof part === 'symbol' ? part.toString() : part));
        // Zod는 허용하지 않은 속성의 부모 위치를 알려 준다. 속성마다 정확한 위치로 나눈다.
        return issue.code === 'unrecognized_keys'
            ? issue.keys.map((key) => ({
                  path: [...path, key],
                  message: `허용하지 않은 속성입니다: ${key}`,
              }))
            : [{ path, message: issue.message }];
    });
}
