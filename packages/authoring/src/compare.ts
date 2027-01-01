import type { AuthorLessonDefinition, JsonValue } from '@learning/contract';

/** 비교하는 항목. 문제의 평가 정보는 그 문제에 포함한다. */
export interface LessonItem {
    readonly target: 'lesson' | 'variable' | 'component';
    readonly id: string;
    /** 컴포넌트의 종류. 다른 항목에는 없다. */
    readonly type?: string;
}

/** 항목 안에서 달라진 값 하나 */
export interface FieldChange {
    /** 항목 안의 위치. 예: `['props', 'question']`, `['assessment', 'key', 'correctOptionId']` */
    readonly path: readonly (string | number)[];
    /** 이전 값. 새로 생긴 값이면 없다. */
    readonly before?: JsonValue;
    /** 새 값. 없어진 값이면 없다. */
    readonly after?: JsonValue;
}

export interface ItemChange extends LessonItem {
    readonly kind: 'added' | 'removed' | 'changed';
    readonly fields: readonly FieldChange[];
}

export interface LessonComparison {
    readonly changes: readonly ItemChange[];
    /** 내용이 그대로인 변수와 컴포넌트 */
    readonly unchanged: readonly LessonItem[];
}

/**
 * 두 수업의 차이를 항목별로 구한다. 생성기의 설명을 쓰지 않고 실제 내용만 비교한다.
 *
 * @param before 이전 수업. 새 수업이라 없으면 undefined이며 모든 항목이 추가로 나온다.
 * @param after 새 수업
 */
export function compareLessons(
    before: AuthorLessonDefinition | undefined,
    after: AuthorLessonDefinition
): LessonComparison {
    const previous = before ? listEntries(before) : [];
    const next = listEntries(after);
    const changes: ItemChange[] = [];
    const unchanged: LessonItem[] = [];
    for (const { item, content } of previous) {
        const current = find(next, item);
        if (!current) {
            changes.push({ ...item, kind: 'removed', fields: diff(content) });
            continue;
        }
        const fields = [
            ...diff(content, current.content),
            ...(before && item.target === 'lesson' ? diffOrder(before, after) : []),
        ];
        if (fields.length > 0) changes.push({ ...current.item, kind: 'changed', fields });
        else if (item.target !== 'lesson') unchanged.push(item);
    }
    return { changes: [...changes, ...addedEntries(previous, next)], unchanged };
}

function addedEntries(previous: readonly Entry[], next: readonly Entry[]): ItemChange[] {
    return next
        .filter(({ item }) => !find(previous, item))
        .map(({ item, content }) => ({ ...item, kind: 'added', fields: diff(undefined, content) }));
}

/** 비교할 항목과 그 내용 */
interface Entry {
    readonly item: LessonItem;
    readonly content: JsonValue;
}

function listEntries(lesson: AuthorLessonDefinition): Entry[] {
    const { title, objective, tutorPolicy } = lesson;
    return [
        {
            item: { target: 'lesson', id: lesson.id },
            content: { title, objective, tutorPolicy: { ...tutorPolicy } },
        },
        ...lesson.variables.map(({ id, ...content }): Entry => ({
            item: { target: 'variable', id },
            content,
        })),
        ...lesson.components.map(({ id, ...node }): Entry => {
            const found = lesson.assessment.find(({ componentId }) => componentId === id);
            const assessment = found && {
                key: found.key,
                hints: found.hints,
                explanation: found.explanation,
            };
            return {
                item: { target: 'component', id, type: node.type },
                content: { ...node, ...(assessment && { assessment }) },
            };
        }),
    ];
}

function find(entries: readonly Entry[], { target, id }: LessonItem): Entry | undefined {
    return entries.find(({ item }) => item.target === target && item.id === id);
}

/** 두 수업에 모두 있는 컴포넌트의 순서를 비교한다. 추가와 삭제는 순서 변경이 아니다. */
function diffOrder(before: AuthorLessonDefinition, after: AuthorLessonDefinition): FieldChange[] {
    const previous = before.components.map(({ id }) => id);
    const next = after.components.map(({ id }) => id);
    const kept = previous.filter((id) => next.includes(id));
    const reordered = next.filter((id) => previous.includes(id));
    return kept.every((id, index) => id === reordered[index])
        ? []
        : [{ path: ['components'], before: kept, after: reordered }];
}

/** 달라진 값을 가장 안쪽까지 찾는다. 한쪽에만 있거나 길이가 다른 목록은 한 값으로 본다. */
function diff(
    before: JsonValue | undefined,
    after?: JsonValue,
    path: FieldChange['path'] = []
): FieldChange[] {
    if (before === after) return [];
    if (isList(before) && isList(after) && before.length === after.length) {
        return before.flatMap((item, index) => diff(item, after[index], [...path, index]));
    }
    const fields = diffRecord(before, after, path);
    if (fields) return fields;
    return [
        { path, ...(before !== undefined && { before }), ...(after !== undefined && { after }) },
    ];
}

function diffRecord(
    before: JsonValue | undefined,
    after: JsonValue | undefined,
    path: FieldChange['path']
): FieldChange[] | undefined {
    // 새로 생기거나 없어진 객체도 안쪽 값마다 알린다.
    const [previous, next] = [orEmpty(before, after), orEmpty(after, before)];
    if (isRecord(previous) && isRecord(next)) {
        const keys = [...new Set([...Object.keys(previous), ...Object.keys(next)])];
        const fields = keys.flatMap((key) =>
            diff(read(previous, key), read(next, key), [...path, key])
        );
        if (keys.length > 0 || (before !== undefined && after !== undefined)) return fields;
    }
    return undefined;
}

type JsonRecord = Readonly<Record<string, JsonValue>>;

function orEmpty(
    value: JsonValue | undefined,
    other: JsonValue | undefined
): JsonValue | undefined {
    return value === undefined && isRecord(other) ? {} : value;
}

function read(record: JsonRecord, key: string): JsonValue | undefined {
    return Object.hasOwn(record, key) ? record[key] : undefined;
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
    return Array.isArray(value);
}

function isRecord(value: JsonValue | undefined): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
