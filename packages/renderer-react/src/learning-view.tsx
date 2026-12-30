import type { JsonValue } from '@learning/contract';
import type { CommandRejection, RuntimeSnapshot } from '@learning/runtime';
import { Fragment, useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { LessonSession, SessionPart } from './session.js';
import type { SubmissionOutcome, SubmitAnswer, VariableControl } from './view.js';

export interface LearningViewProps {
    /** 표시할 수업. 다른 실행으로 바꾸면 고른 답과 판정도 처음 상태가 된다. */
    readonly session: LessonSession;
    readonly submitAnswer: SubmitAnswer;
}

/** 수업 하나를 표시한다. Studio의 미리보기와 Learn이 함께 사용한다. */
export function LearningView({ session, submitAnswer }: LearningViewProps): ReactElement {
    return <LessonBody key={session.key} session={session} submitAnswer={submitAnswer} />;
}

function LessonBody({ session, submitAnswer }: LearningViewProps): ReactElement {
    const { definition, parts, subscribe, snapshot: read } = session;
    const snapshot = useSyncExternalStore(subscribe, read, read);
    const { refusal, change } = useVariableChange(session);
    return (
        <article className="learning-lesson">
            <header className="learning-header">
                <h1>{definition.title}</h1>
                <p>{definition.objective}</p>
            </header>
            {parts.map((part) => (
                <Fragment key={part.node.id}>
                    {part.render({
                        observation: snapshot.observations[part.node.id],
                        variable: (binding) =>
                            controlVariable({ session, part, snapshot, change }, binding),
                        submit: (answer) =>
                            submitSafely({ session, submitAnswer }, part.node.id, answer),
                    })}
                    {refusal?.componentId === part.node.id && (
                        <p className="learning-status" role="alert" data-tone="bad">
                            값을 바꾸지 못했습니다. {REASONS[refusal.rejection.code]}
                        </p>
                    )}
                </Fragment>
            ))}
        </article>
    );
}

type ChangeVariable = (componentId: string, variableId: string, value: number) => void;

interface Refusal {
    /** 변경을 요청한 컴포넌트. 이유를 그 바로 아래에 보여 준다. */
    readonly componentId: string;
    readonly rejection: CommandRejection;
}

/** 엔진에 변경을 요청하고 거부한 이유를 다음 요청까지 기억한다. */
function useVariableChange(session: LessonSession): {
    readonly refusal: Refusal | undefined;
    readonly change: ChangeVariable;
} {
    const [refusal, setRefusal] = useState<Refusal>();
    const change: ChangeVariable = (componentId, variableId, value) => {
        const result = session.runtime.dispatch({ type: 'setVariable', variableId, value });
        setRefusal(result.ok ? undefined : { componentId, rejection: result.error });
        if (!result.ok && result.error.code === 'derivationFailed') {
            session.onError(result.error.cause);
        }
    };
    return { refusal, change };
}

const REASONS: Readonly<Record<CommandRejection['code'], string>> = {
    unknownVariable: '수업에 없는 변수입니다.',
    notFinite: '숫자를 입력해 주세요.',
    outOfRange: '정해진 범위를 벗어났습니다.',
    offStep: '정해진 간격에 맞지 않습니다.',
    derivationFailed: '이 값으로는 계산할 수 없습니다.',
    busy: '잠시 뒤에 다시 시도해 주세요.',
    disposed: '끝난 수업입니다. 새로 시작해 주세요.',
};

interface ControlContext {
    readonly session: LessonSession;
    readonly part: SessionPart;
    readonly snapshot: RuntimeSnapshot;
    readonly change: ChangeVariable;
}

function controlVariable(
    { session, part, snapshot, change }: ControlContext,
    binding: string
): VariableControl {
    const variableId = part.node.bindings[binding];
    const definition = session.definition.variables.find(({ id }) => id === variableId);
    const value = definition && snapshot.variables[definition.id];
    if (!definition || value === undefined) {
        throw new Error(`${part.node.id}의 화면이 연결하지 않은 ${binding}을(를) 읽었습니다.`);
    }
    return {
        definition,
        value,
        change: (next) => {
            change(part.node.id, definition.id, next);
        },
    };
}

/** 채점 창구가 약속을 어기고 예외를 던져도 화면이 채점 중에 멈추지 않게 한다. */
async function submitSafely(
    { session, submitAnswer }: LearningViewProps,
    componentId: string,
    answer: JsonValue
): Promise<SubmissionOutcome> {
    try {
        return await submitAnswer(componentId, answer);
    } catch (error) {
        session.onError(error);
        return { ok: false, error: { code: 'unavailable' } };
    }
}
