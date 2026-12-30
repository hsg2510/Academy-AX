import { openLearnerLesson } from '@learning/contract';
import type {
    ComponentNode,
    ComponentRegistry,
    LearnerLesson,
    LearnerLessonDefinition,
    LessonIssue,
    Result,
} from '@learning/contract';
import { createRuntime } from '@learning/runtime';
import type { LearningRuntime, RuntimeSnapshot } from '@learning/runtime';
import type { ViewRegistry } from './registry.js';
import type { BoundView } from './view.js';

/**
 * 수업을 표시할 수 없는 이유
 * - `missingView` 컴포넌트의 화면을 등록하지 않았다.
 * - `incompatibleView` 화면이 기대하는 속성이나 연결이 수업과 다르다.
 */
export interface ViewIssue {
    readonly code: 'missingView' | 'incompatibleView';
    /** 수업 문서 안의 위치. 예: `['components', 1]` */
    readonly path: readonly (string | number)[];
    readonly message: string;
}

export interface LessonSessionOptions {
    /** 이 앱이 실행할 수 있는 컴포넌트 */
    readonly components: ComponentRegistry;
    /** 이 앱이 표시할 수 있는 화면 */
    readonly views: ViewRegistry;
    /** 화면에 원인을 보여 줄 수 없는 오류를 기록한다. 계산 실패의 원인과 채점 창구의 예외를 받는다. */
    readonly onError: (error: unknown) => void;
}

/** 수업의 컴포넌트와 그 화면의 짝. */
export interface SessionPart {
    readonly node: ComponentNode;
    readonly render: BoundView;
}

/** 한 번 실행한 수업. 변수 상태를 혼자 소유하며 다른 실행과 공유하지 않는다. */
export interface LessonSession {
    /** 실행을 구분하는 값. 새로 실행하면 달라져 이전 화면의 입력이 남지 않는다. */
    readonly key: string;
    readonly definition: LearnerLessonDefinition;
    readonly runtime: LearningRuntime;
    /** 화면에 표시할 순서와 같다. */
    readonly parts: readonly SessionPart[];
    readonly subscribe: (listener: () => void) => () => void;
    readonly snapshot: () => RuntimeSnapshot;
    readonly onError: (error: unknown) => void;
}

let sessions = 0;

/**
 * 서버에서 받은 학생용 수업을 검증하고 처음 상태로 실행한다. 새로 시작할 때도 다시 호출한다.
 *
 * @param definition 아직 검증하지 않은 학생용 수업
 * @returns 실행한 수업 또는 열 수 없는 모든 이유
 */
export function openLessonSession(
    definition: unknown,
    { components, views, onError }: LessonSessionOptions
): Result<LessonSession, readonly (LessonIssue | ViewIssue)[]> {
    const opened = openLearnerLesson(components, definition);
    if (!opened.ok) return opened;
    const parts = bindViews(opened.value, views);
    if (!parts.ok) return parts;

    const runtime = createRuntime(opened.value, { onListenerError: onError });
    sessions += 1;
    return {
        ok: true,
        value: Object.freeze({
            key: String(sessions),
            definition: opened.value.definition,
            runtime,
            parts: parts.value,
            subscribe: (listener: () => void) => runtime.subscribe(listener),
            snapshot: () => runtime.snapshot(),
            onError,
        }),
    };
}

function bindViews(
    lesson: LearnerLesson,
    views: ViewRegistry
): Result<readonly SessionPart[], readonly ViewIssue[]> {
    const parts: SessionPart[] = [];
    const issues: ViewIssue[] = [];
    for (const [index, { node }] of lesson.components.entries()) {
        const view = views.lookup(node.type, node.version);
        const render = view?.bind(node);
        if (render) {
            parts.push({ node, render });
            continue;
        }
        const name = `${node.type}@${String(node.version)}`;
        issues.push({
            code: view ? 'incompatibleView' : 'missingView',
            path: ['components', index],
            message: view
                ? `${name}의 화면이 ${node.id}의 속성이나 연결과 맞지 않습니다.`
                : `${name}의 화면을 등록하지 않았습니다.`,
        });
    }
    return issues.length > 0 ? { ok: false, error: issues } : { ok: true, value: parts };
}
