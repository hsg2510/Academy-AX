import type { AuthorLesson } from '@learning/contract';
import type { ProposalResult } from './proposal-client';
import type { ReviewReply } from './review-reply';

export interface ChatMessage {
    readonly id: number;
    readonly from: 'teacher' | 'studio';
    readonly text: string;
    /** 거부한 이유. 없으면 빈 목록이다. */
    readonly details: readonly string[];
    readonly failed: boolean;
}

/** 수업 하나의 문구 검토. 결과가 오기 전에는 `waiting`이다. */
export type ReviewState = ReviewReply | { readonly kind: 'waiting' };

/** Studio에서 고치고 있는 수업. 새로고침하면 사라진다. */
export interface DraftState {
    /** 교사가 확정한 수업. ‘적용’에서만 바뀐다. 새 수업을 적용하기 전에는 undefined다. */
    readonly lesson: AuthorLesson | undefined;
    /** 교사가 아직 결정하지 않은 제안 */
    readonly proposal: AuthorLesson | undefined;
    /** 제안을 기다리는 중인지 여부 */
    readonly waiting: boolean;
    /** 미리보기를 구분하는 번호. 바뀌면 미리보기를 처음 상태로 다시 실행한다. */
    readonly run: number;
    readonly messages: readonly ChatMessage[];
    /** 마지막 적용을 알린 메시지의 ID. 확정한 수업의 문구 검토를 이 메시지 아래에 보여 준다. */
    readonly appliedAt: number | undefined;
    /** 확정한 수업과 제안의 문구 검토. 제안을 받기 전에는 비어 있다. */
    readonly reviews: ReadonlyMap<AuthorLesson, ReviewState>;
}

export type DraftEvent =
    | { readonly type: 'sent'; readonly text: string }
    | { readonly type: 'replied'; readonly result: ProposalResult }
    /** 실패한 검토를 다시 시작했다. */
    | { readonly type: 'reviewing'; readonly lesson: AuthorLesson }
    | { readonly type: 'reviewed'; readonly lesson: AuthorLesson; readonly result: ReviewReply }
    | { readonly type: 'applied' | 'discarded' | 'restarted' };

/** @param lesson 고칠 수업. 새 수업을 만들려면 undefined */
export function startDraft(lesson: AuthorLesson | undefined): DraftState {
    return {
        lesson,
        proposal: undefined,
        waiting: false,
        run: 0,
        messages: [],
        appliedAt: undefined,
        reviews: new Map(),
    };
}

/** 새 요청을 보낼 수 있는지 여부. 제안은 한 번에 하나만 다룬다. */
export function canSend({ waiting, proposal }: DraftState): boolean {
    return !waiting && !proposal;
}

/** 화면에 보이는 수업의 문구 검토. 아직 검토하지 않았으면 undefined */
export function reviewOf({ lesson, proposal, reviews }: DraftState): ReviewState | undefined {
    const shown = proposal ?? lesson;
    return shown && reviews.get(shown);
}

export function reduceDraft(state: DraftState, event: DraftEvent): DraftState {
    switch (event.type) {
        case 'sent': {
            return say({ ...state, waiting: true }, { from: 'teacher', text: event.text });
        }
        case 'replied': {
            return receive({ ...state, waiting: false }, event.result);
        }
        case 'applied':
        case 'discarded': {
            return decide(state, event.type);
        }
        case 'reviewing': {
            return setReview(state, event.lesson, { kind: 'waiting' });
        }
        case 'reviewed': {
            return setReview(state, event.lesson, event.result);
        }
        case 'restarted': {
            return { ...state, run: state.run + 1 };
        }
    }
}

function decide(state: DraftState, decision: 'applied' | 'discarded'): DraftState {
    if (!state.proposal) return state;
    const lesson = decision === 'applied' ? state.proposal : state.lesson;
    const decided = { ...state, lesson, proposal: undefined, reviews: keepReview(state, lesson) };
    return decision === 'applied'
        ? // 이미 미리보기에서 실행하고 있는 수업이므로 다시 실행하지 않는다.
          say({ ...decided, appliedAt: state.messages.length }, { text: '제안을 적용했습니다.' })
        : say({ ...decided, run: state.run + 1 }, { text: '제안을 버렸습니다.' });
}

/** 버리거나 바뀐 수업의 검토는 지운다. 늦게 온 결과가 다른 수업에 보이지 않는다. */
function keepReview(
    { reviews }: DraftState,
    lesson: AuthorLesson | undefined
): DraftState['reviews'] {
    return new Map([...reviews].filter(([reviewed]) => reviewed === lesson));
}

/** 이미 지운 수업의 결과는 무시한다. */
function setReview(state: DraftState, lesson: AuthorLesson, review: ReviewState): DraftState {
    if (!state.reviews.has(lesson)) return state;
    return { ...state, reviews: new Map(state.reviews).set(lesson, review) };
}

const REJECTIONS: Readonly<Record<Extract<ProposalResult, { kind: 'rejected' }>['code'], string>> =
    {
        invalidRequest: '요청을 처리하지 못했습니다.',
        generationFailed: '제안을 만들지 못했습니다. 다시 보내 주세요.',
        malformedResponse: '제안의 형식이 잘못되어 반영하지 않았습니다.',
        commandFailed: '수업에 없는 항목을 고치려고 해서 반영하지 않았습니다.',
        limitExceeded: '수업에 넣을 수 있는 개수를 넘어 반영하지 않았습니다.',
        invalidLesson: '수업 검사를 통과하지 못해 반영하지 않았습니다.',
        noChange: '바꿀 내용이 없어 반영하지 않았습니다.',
    };

function receive(state: DraftState, result: ProposalResult): DraftState {
    switch (result.kind) {
        case 'proposal': {
            const proposed = {
                ...state,
                proposal: result.lesson,
                run: state.run + 1,
                reviews: new Map(state.reviews).set(result.lesson, { kind: 'waiting' }),
            } as const;
            const text = state.lesson
                ? '제안을 만들었습니다. 바뀌는 내용을 확인해 주세요.'
                : '새 수업을 제안합니다. 내용을 확인해 주세요.';
            return say(proposed, { text });
        }
        case 'question': {
            return say(state, { text: result.text });
        }
        case 'rejected': {
            const details = result.issues.map(({ path, message }) =>
                path.length > 0 ? `${message} (위치: ${path.join('.')})` : message
            );
            return say(state, { text: REJECTIONS[result.code], details, failed: true });
        }
        case 'unavailable': {
            const text = '서버에 연결하지 못했습니다. 다시 보내 주세요.';
            return say(state, { text, failed: true });
        }
    }
}

function say(
    state: DraftState,
    message: Pick<ChatMessage, 'text'> & Partial<ChatMessage>
): DraftState {
    const id = state.messages.length;
    const added = { from: 'studio', details: [], failed: false, ...message, id } as const;
    return { ...state, messages: [...state.messages, added] };
}
