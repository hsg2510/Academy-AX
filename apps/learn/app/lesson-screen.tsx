'use client';

import { createAnswerClient } from '@learning/answer-http';
import type { LearnerLessonDefinition } from '@learning/contract';
import { LearningView } from '@learning/renderer-react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { openSession } from '../lib/session';

export interface LessonScreenProps {
    readonly definition: LearnerLessonDefinition;
}

/** 학생 한 명이 실행하는 수업 */
export function LessonScreen({ definition }: LessonScreenProps): ReactElement {
    const [submitAnswer] = useState(() =>
        createAnswerClient(`/api/lessons/${definition.id}/answers`)
    );
    const [session] = useState(() => openSession(definition));
    if (!session) return <p role="alert">수업을 열 수 없습니다.</p>;
    return <LearningView session={session} submitAnswer={submitAnswer} />;
}
