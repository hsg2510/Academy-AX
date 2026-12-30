import type { AuthorLesson } from '@learning/contract';
import type { ProposalResult } from './proposal-client';

export interface ChatMessage {
    readonly id: number;
    readonly from: 'teacher' | 'studio';
    readonly text: string;
    /** 거부한 이유. 없으면 빈 목록이다. */
    readonly details: readonly string[];
    readonly failed: boolean;
}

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
}

export type DraftEvent =
    | { readonly type: 'sent'; readonly text: string }
    | { readonly type: 'replied'; readonly result: ProposalResult }
    | { readonly type: 'applied' | 'discarded' | 'restarted' };

/** @param lesson 고칠 수업. 새 수업을 만들려면 undefined */
export function startDraft(lesson: AuthorLesson | undefined): DraftState {
    return { lesson, proposal: undefined, waiting: false, run: 0, messages: [] };
}

/** 새 요청을 보낼 수 있는지 여부. 제안은 한 번에 하나만 다룬다. */
export function canSend({ waiting, proposal }: DraftState): boolean {
    return !waiting && !proposal;
}

export function reduceDraft(state: DraftState, event: DraftEvent): DraftState {
    switch (event.type) {
        case 'sent': {
            return say({ ...state, waiting: true }, { from: 'teacher', text: event.text });
        }
        case 'replied': {
            return receive({ ...state, waiting: false }, event.result);
        }
        case 'applied': {
            if (!state.proposal) return state;
            // 이미 미리보기에서 실행하고 있는 수업이므로 다시 실행하지 않는다.
            const applied = { ...state, lesson: state.proposal, proposal: undefined };
            return say(applied, { text: '제안을 적용했습니다.' });
        }
        case 'discarded': {
            if (!state.proposal) return state;
            const discarded = { ...state, proposal: undefined, run: state.run + 1 };
            return say(discarded, { text: '제안을 버렸습니다.' });
        }
        case 'restarted': {
            return { ...state, run: state.run + 1 };
        }
    }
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
            const proposed = { ...state, proposal: result.lesson, run: state.run + 1 };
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
