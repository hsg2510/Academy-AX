import type { Grade, JsonValue } from '@learning/contract';
import { useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { SubmissionFailure, SubmissionOutcome } from './view.js';

/** 문제 하나의 제출 상태. */
export type SubmissionState =
    | { readonly status: 'idle' }
    | { readonly status: 'grading' }
    | { readonly status: 'graded'; readonly grade: Grade }
    | { readonly status: 'failed'; readonly failure: SubmissionFailure };

export interface Submission {
    readonly state: SubmissionState;
    /** 답을 제출한다. 이미 채점하고 있으면 무시한다. */
    readonly send: (answer: JsonValue) => void;
    /** 답이 바뀌었을 때 이전 판정을 지운다. 채점하고 있으면 무시한다. */
    readonly clear: () => void;
}

const IDLE: SubmissionState = { status: 'idle' };

/** 문제 화면이 공통으로 쓰는 제출 절차. 한 번에 답 하나만 채점한다. */
export function useSubmission(
    submit: (answer: JsonValue) => Promise<SubmissionOutcome>
): Submission {
    const [state, setState] = useState<SubmissionState>(IDLE);
    // 같은 화면 갱신 안에서 두 번 눌러도 한 번만 보내도록 상태와 별도로 기억한다.
    const grading = useRef(false);

    const send = (answer: JsonValue): void => {
        if (grading.current) return;
        grading.current = true;
        setState({ status: 'grading' });
        submit(answer)
            .then((outcome) => {
                grading.current = false;
                setState(
                    outcome.ok
                        ? { status: 'graded', grade: outcome.value }
                        : { status: 'failed', failure: outcome.error }
                );
            })
            .catch((error: unknown) => {
                grading.current = false;
                setState({ status: 'failed', failure: { code: 'unavailable' } });
                console.error(error);
            });
    };
    const clear = (): void => {
        if (!grading.current) setState(IDLE);
    };
    return { state, send, clear };
}

/** 제출 상태를 알리는 문구. 화면 낭독기가 바뀐 내용을 읽도록 항상 자리를 차지한다. */
export function SubmissionStatus({ state }: { readonly state: SubmissionState }): ReactElement {
    const { tone, text } = describe(state);
    return (
        <p className="learning-status" role="status" data-tone={tone}>
            {text}
        </p>
    );
}

function describe(state: SubmissionState): { tone: string; text: string } {
    switch (state.status) {
        case 'idle': {
            return { tone: 'none', text: '' };
        }
        case 'grading': {
            return { tone: 'none', text: '채점하고 있습니다' };
        }
        case 'graded': {
            return state.grade.verdict === 'correct'
                ? { tone: 'good', text: '정답입니다' }
                : { tone: 'bad', text: '오답입니다' };
        }
        case 'failed': {
            return state.failure.code === 'rejected'
                ? { tone: 'bad', text: '이 답은 채점할 수 없습니다. 답을 확인해 주세요.' }
                : { tone: 'bad', text: '채점하지 못했습니다. 다시 제출해 주세요.' };
        }
    }
}
