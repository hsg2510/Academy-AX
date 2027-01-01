import { normalizeVariable, observeComponent } from '@learning/contract';
import type { JsonValue, LearnerLesson, Result } from '@learning/contract';
import type {
    CommandOutcome,
    CommandRejection,
    LearningRuntime,
    RuntimeCommand,
    RuntimeOptions,
    RuntimeSnapshot,
} from './types.js';

type Variables = ReadonlyMap<string, number>;

interface Subscription {
    readonly listener: () => void;
}

/** 변수 상태의 유일한 소유자. 새 상태를 모두 계산한 뒤 한 번에 교체한다. */
export class LessonRuntime implements LearningRuntime {
    readonly #lesson: LearnerLesson;
    readonly #onListenerError: RuntimeOptions['onListenerError'];
    readonly #subscriptions = new Set<Subscription>();
    #variables: Variables;
    #snapshot: RuntimeSnapshot;
    #notifying = false;
    #disposed = false;

    constructor(lesson: LearnerLesson, { onListenerError }: RuntimeOptions) {
        this.#lesson = lesson;
        this.#onListenerError = onListenerError;
        this.#variables = initialVariables(lesson);
        const observations = observe(lesson, this.#variables);
        if (!observations.ok) {
            // 검증에서 같은 계산에 성공했다. 여기서 실패하면 플러그인이 순수 함수 규칙을 어긴 것이다.
            throw new Error('검증한 수업의 초깃값을 계산하지 못했습니다.', {
                cause: observations.error,
            });
        }
        this.#snapshot = createSnapshot(0, this.#variables, observations.value);
    }

    snapshot(): RuntimeSnapshot {
        return this.#snapshot;
    }

    dispatch(command: RuntimeCommand): Result<CommandOutcome, CommandRejection> {
        if (this.#disposed) return { ok: false, error: { code: 'disposed' } };
        if (this.#notifying) return { ok: false, error: { code: 'busy' } };

        const variables = this.#nextVariables(command);
        if (!variables.ok) return variables;
        if (isSame(this.#variables, variables.value)) {
            return { ok: true, value: { changed: false, snapshot: this.#snapshot } };
        }
        return this.#commitVariables(variables.value);
    }

    #commitVariables(variables: Variables): Result<CommandOutcome, CommandRejection> {
        const observations = observe(this.#lesson, variables);
        if (!observations.ok) return observations;

        const snapshot = createSnapshot(this.#snapshot.version + 1, variables, observations.value);
        this.#variables = variables;
        this.#snapshot = snapshot;
        this.#notify();
        return { ok: true, value: { changed: true, snapshot } };
    }

    subscribe(listener: () => void): () => void {
        const subscription = { listener };
        if (!this.#disposed) this.#subscriptions.add(subscription);
        return () => {
            this.#subscriptions.delete(subscription);
        };
    }

    dispose(): void {
        this.#disposed = true;
        this.#subscriptions.clear();
    }

    #nextVariables(command: RuntimeCommand): Result<Variables, CommandRejection> {
        switch (command.type) {
            case 'reset': {
                return { ok: true, value: initialVariables(this.#lesson) };
            }
            case 'setVariable': {
                const { variableId } = command;
                const variable = this.#lesson.definition.variables.find(
                    ({ id }) => id === variableId
                );
                if (!variable) return { ok: false, error: { code: 'unknownVariable', variableId } };
                const value = normalizeVariable(variable, command.value);
                return value.ok
                    ? { ok: true, value: new Map(this.#variables).set(variableId, value.value) }
                    : { ok: false, error: { code: value.error, variableId } };
            }
        }
    }

    #notify(): void {
        this.#notifying = true;
        try {
            // 알리는 동안 등록한 구독자는 다음 변경부터 받는다.
            const targets = [...this.#subscriptions];
            for (const subscription of targets) {
                // 앞선 구독자가 해제하거나 종료했으면 호출하지 않는다.
                if (this.#subscriptions.has(subscription)) this.#call(subscription);
            }
        } finally {
            this.#notifying = false;
        }
    }

    #call({ listener }: Subscription): void {
        try {
            listener();
        } catch (error) {
            this.#report(error);
        }
    }

    #report(error: unknown): void {
        try {
            this.#onListenerError(error);
        } catch {
            // 기록에 실패해도 이미 반영한 상태와 나머지 구독자는 유지한다.
        }
    }
}

function initialVariables(lesson: LearnerLesson): Variables {
    return new Map(lesson.definition.variables.map(({ id, initial }) => [id, initial]));
}

function isSame(current: Variables, next: Variables): boolean {
    return [...next].every(([id, value]) => current.get(id) === value);
}

function observe(
    lesson: LearnerLesson,
    variables: Variables
): Result<ReadonlyMap<string, JsonValue>, CommandRejection> {
    const observations = new Map<string, JsonValue>();
    for (const component of lesson.components) {
        const observed = observeComponent(component, variables);
        if (observed === undefined) continue;
        if (!observed.ok) {
            const { id: componentId } = component.node;
            const cause = observed.error;
            return { ok: false, error: { code: 'derivationFailed', componentId, cause } };
        }
        observations.set(component.node.id, observed.value);
    }
    return { ok: true, value: observations };
}

function createSnapshot(
    version: number,
    variables: Variables,
    observations: ReadonlyMap<string, JsonValue>
): RuntimeSnapshot {
    return Object.freeze({
        version,
        variables: Object.freeze(Object.fromEntries(variables)),
        observations: Object.freeze(Object.fromEntries(observations)),
    });
}
