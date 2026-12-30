'use client';

import { createAnswerClient } from '@learning/answer-http';
import type { LearnerLessonDefinition } from '@learning/contract';
import { LearningView } from '@learning/renderer-react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { openSession } from '../lib/session';

export interface PreviewProps {
    readonly definition: LearnerLessonDefinition;
}

/** 교사가 학생처럼 조작해 보는 화면. 새로 시작하면 바꾼 값과 제출한 답을 버린다. */
export function Preview({ definition }: PreviewProps): ReactElement {
    const [submitAnswer] = useState(() =>
        createAnswerClient(`/api/lessons/${definition.id}/answers`)
    );
    const [session, setSession] = useState(() => openSession(definition));

    const restart = (): void => {
        session?.runtime.dispose();
        setSession(openSession(definition));
    };
    return (
        <>
            <header className="studio-bar">
                <strong>Studio</strong>
                <span>미리보기</span>
                <button type="button" onClick={restart}>
                    새로 시작
                </button>
            </header>
            <main>
                {session ? (
                    <LearningView session={session} submitAnswer={submitAnswer} />
                ) : (
                    <p role="alert">수업을 열 수 없습니다.</p>
                )}
            </main>
        </>
    );
}
