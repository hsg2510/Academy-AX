import type { FieldChange, ItemChange, LessonItem } from '@learning/authoring';
import type { AuthorLesson, JsonValue } from '@learning/contract';
import { z } from 'zod';

const COMPONENT_NAMES = new Map([
    ['basic.text', '안내문'],
    ['basic.slider', '슬라이더'],
    ['basic.multipleChoice', '객관식 문제'],
    ['math.functionGraph', '함수 그래프'],
]);

/** 화면에 보여 줄 속성 이름. 여기에 없는 속성은 수업 파일의 이름을 그대로 보여 준다. */
const FIELD_NAMES = new Map([
    ['title', '제목'],
    ['objective', '학습 목표'],
    ['components', '순서'],
    ['initial', '초깃값'],
    ['min', '최솟값'],
    ['max', '최댓값'],
    ['step', '간격'],
    ['text', '문구'],
    ['label', '이름'],
    ['question', '질문'],
    ['options', '선택지'],
    ['probes', '관찰할 x'],
    ['functions', '함수'],
    ['bindings', '연결한 변수'],
    ['hints', '힌트'],
    ['explanation', '해설'],
]);

/** 이름에 드러내지 않는 묶음 */
const WRAPPERS = new Set<string | number>(['props', 'assessment', 'key']);

const KINDS = { added: '추가', removed: '삭제', changed: '변경' } as const;

/** 예: `객관식 문제 q3`, `변수 base` */
export function nameItem({ target, id, type = '' }: LessonItem): string {
    if (target === 'lesson') return '수업 정보';
    return target === 'variable' ? `변수 ${id}` : `${COMPONENT_NAMES.get(type) ?? type} ${id}`;
}

/** 예: `객관식 문제 q3 추가` */
export function titleOf(change: ItemChange): string {
    return `${nameItem(change)} ${KINDS[change.kind]}`;
}

/** 화면에 보여 줄 변경 한 줄 */
export interface FieldText {
    readonly name: string;
    readonly before?: string;
    readonly after?: string;
}

interface Lessons {
    /** 새 수업이면 undefined */
    readonly before: AuthorLesson | undefined;
    readonly after: AuthorLesson;
}

/**
 * 바뀐 값을 교사가 읽을 글로 바꾼다. 정답은 선택지 ID 대신 문구로 비교한다.
 *
 * @param lessons 정답의 문구와 추가한 위치를 찾는 데 쓰는 이전 수업과 새 수업
 */
export function describeFields(change: ItemChange, lessons: Lessons): FieldText[] {
    const fields = change.fields
        .filter(({ path }) => path.at(-1) !== 'correctOptionId')
        .filter((field) => change.kind === 'changed' || !isObvious(field))
        .map(({ path, before, after }) => ({
            name: nameField(path),
            ...(before !== undefined && { before: formatValue(before) }),
            ...(after !== undefined && { after: formatValue(after) }),
        }));
    if (change.target !== 'component') return fields;
    return [
        // 새 수업은 모든 항목을 순서대로 보여 주므로 위치를 따로 적지 않는다.
        ...(lessons.before ? describePosition(change, lessons.after) : []),
        ...fields,
        ...describeAnswer(change, lessons),
    ];
}

function describePosition({ kind, id }: ItemChange, { definition }: AuthorLesson): FieldText[] {
    if (kind !== 'added') return [];
    const index = definition.components.findIndex((node) => node.id === id);
    const previous = definition.components[index - 1];
    const after = previous ? `${nameItem({ target: 'component', ...previous })} 다음` : '맨 앞';
    return [{ name: '위치', after }];
}

/** 정답의 ID가 그대로여도 그 선택지의 문구가 바뀌면 다른 답이 정답이 된다. */
function describeAnswer({ id }: ItemChange, lessons: Lessons): FieldText[] {
    const before = lessons.before && findAnswer(lessons.before, id);
    const after = findAnswer(lessons.after, id);
    if (before === after) return [];
    return [
        {
            name: '정답',
            ...(before !== undefined && { before }),
            ...(after !== undefined && { after }),
        },
    ];
}

/** 추가하거나 삭제한 항목의 제목에 이미 드러난 값, 빈 연결, 고를 수 없는 튜터 정책은 적지 않는다. */
function isObvious({ path, before, after }: FieldChange): boolean {
    const [root] = path;
    const empty = JSON.stringify(before ?? after) === '{}';
    const fixed = root === 'type' || root === 'version' || root === 'tutorPolicy';
    return fixed || (root === 'bindings' && empty);
}

/** 항목 안의 위치를 교사가 읽을 이름으로 바꾼다. 예: `힌트 1번째` */
export function nameField(path: FieldChange['path']): string {
    const parts = path
        .filter((part) => !WRAPPERS.has(part))
        .map((part) =>
            typeof part === 'number' ? `${String(part + 1)}번째` : (FIELD_NAMES.get(part) ?? part)
        );
    return parts.length > 0 ? parts.join(' ') : path.join(' ');
}

const labeled = z.looseObject({ text: z.string() });

function formatValue(value: JsonValue): string {
    if (typeof value === 'string') return value;
    if (Array.isArray(value)) {
        return value.map((item: JsonValue) => formatValue(item)).join(', ') || '없음';
    }
    const option = labeled.safeParse(value);
    return option.success ? option.data.text : JSON.stringify(value);
}

const choices = z.looseObject({
    options: z.array(z.looseObject({ id: z.string(), text: z.string() })),
});
const answerKey = z.looseObject({ correctOptionId: z.string() });

/** @returns 정답인 선택지의 문구. 객관식 문제가 아니면 undefined */
function findAnswer({ definition }: AuthorLesson, componentId: string): string | undefined {
    const item = definition.assessment.find((entry) => entry.componentId === componentId);
    const node = definition.components.find(({ id }) => id === componentId);
    const key = answerKey.safeParse(item?.key);
    const props = choices.safeParse(node?.props);
    return props.data?.options.find(({ id }) => id === key.data?.correctOptionId)?.text;
}
