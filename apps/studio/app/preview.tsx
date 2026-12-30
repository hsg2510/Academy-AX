'use client';

import type { AuthorLesson } from '@learning/contract';
import { LearningView } from '@learning/renderer-react';
import type { SubmitAnswer } from '@learning/renderer-react';
import { gradeAnswer } from '@learning/runtime';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { openSession } from '../lib/session';

export interface PreviewProps {
    readonly lesson: AuthorLesson;
}

/**
 * 교사가 학생처럼 조작해 보는 화면. 처음 받은 수업을 끝까지 실행한다.
 * 다른 수업을 보여 주거나 새로 시작하려면 `key`를 바꾼다.
 */
export function Preview({ lesson }: PreviewProps): ReactElement {
    const [session] = useState(() => openSession(lesson.toLearner().definition));
    // 저장하지 않은 제안은 서버에 없다. 정답을 이미 받은 교사의 브라우저에서 채점한다.
    const [submitAnswer] = useState(() => gradeWith(lesson));
    return session ? (
        <LearningView session={session} submitAnswer={submitAnswer} />
    ) : (
        <p role="alert">수업을 열 수 없습니다.</p>
    );
}

function gradeWith(lesson: AuthorLesson): SubmitAnswer {
    return (componentId, answer) => {
        const graded = gradeAnswer(lesson, componentId, answer);
        return Promise.resolve(graded.ok ? graded : { ok: false, error: { code: 'rejected' } });
    };
}
