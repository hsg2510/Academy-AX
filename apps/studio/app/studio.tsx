'use client';

import { validateLesson } from '@learning/contract';
import type { AuthorLesson, AuthorLessonDefinition } from '@learning/contract';
import { useReducer, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { components } from '../lib/components';
import { canSend, reduceDraft, startDraft } from '../lib/draft-state';
import type { DraftEvent, DraftState } from '../lib/draft-state';
import { requestProposal } from '../lib/proposal-client';
import { ChangeCard } from './change-card';
import { ChatLog } from './chat-log';
import { Composer } from './composer';
import { Preview } from './preview';
import { StudioBar } from './studio-bar';

export interface StudioProps {
    /** 정답이 포함된 수업 원본. 새 수업을 만들 때는 null */
    readonly definition: AuthorLessonDefinition | null;
    /** 채팅에 넣을 수 있는 예시 요청. 수업이 없을 때와 있을 때 쓰는 요청이 다르다. */
    readonly examples: Readonly<Record<'create' | 'edit', readonly string[]>>;
    /** 예시 요청에만 답할 수 있는지 여부 */
    readonly scripted: boolean;
}

export function Studio({ definition, ...chat }: StudioProps): ReactElement {
    const [opened] = useState(() => definition && validateLesson(components, definition));
    if (opened && !opened.ok) return <p role="alert">수업을 열 수 없습니다.</p>;
    return <Workbench initial={opened?.value} {...chat} />;
}

interface WorkbenchProps extends Omit<StudioProps, 'definition'> {
    readonly initial: AuthorLesson | undefined;
}

/** 왼쪽 채팅에서 만들거나 고치고 오른쪽 미리보기에서 확인한다. */
function Workbench({ initial, ...chat }: WorkbenchProps): ReactElement {
    const [draft, dispatch] = useReducer(reduceDraft, initial, startDraft);
    const { lesson, proposal, run } = draft;
    const shown = proposal ?? lesson;
    const restart = (): void => {
        dispatch({ type: 'restarted' });
    };
    return (
        <>
            <StudioBar
                title={titleOf(draft)}
                unsaved={proposal !== undefined || lesson !== initial}
                onRestart={shown && restart}
            />
            <div className="studio-layout">
                <Chat draft={draft} dispatch={dispatch} {...chat} />
                <main>{shown ? <Preview key={run} lesson={shown} /> : <EmptyPreview />}</main>
            </div>
        </>
    );
}

interface ChatProps extends Omit<StudioProps, 'definition'> {
    readonly draft: DraftState;
    readonly dispatch: (event: DraftEvent) => void;
}

function Chat({ draft, dispatch, examples, scripted }: ChatProps): ReactElement {
    const input = useRef<HTMLTextAreaElement>(null);
    const { lesson, proposal, messages } = draft;

    const send = async (text: string): Promise<boolean> => {
        dispatch({ type: 'sent', text });
        const result = await requestProposal(text, lesson);
        dispatch({ type: 'replied', result });
        return result.kind !== 'unavailable';
    };
    const decide = (type: 'applied' | 'discarded'): void => {
        dispatch({ type });
        // 누른 버튼이 사라지므로 다음에 쓸 입력란으로 초점을 옮긴다.
        input.current?.focus();
    };
    return (
        <aside className="studio-chat" aria-label="제작 채팅">
            <ChatLog messages={messages} creating={!lesson}>
                {proposal && <ChangeCard before={lesson} after={proposal} onDecide={decide} />}
            </ChatLog>
            <Composer
                input={input}
                blocked={explainBlock(draft)}
                label={lesson ? '고칠 내용' : '만들 수업'}
                examples={lesson ? examples.edit : examples.create}
                scripted={scripted}
                onSend={send}
            />
        </aside>
    );
}

function EmptyPreview(): ReactElement {
    return <p className="studio-empty">채팅에 만들 수업을 적으면 여기에서 미리 볼 수 있습니다.</p>;
}

function titleOf({ lesson, proposal }: DraftState): string {
    if (proposal) return '제안 미리보기';
    return lesson ? '미리보기' : '새 수업';
}

function explainBlock(draft: DraftState): string | undefined {
    if (canSend(draft)) return undefined;
    return draft.waiting
        ? '제안을 만들고 있습니다.'
        : '제안을 적용하거나 버린 뒤에 보낼 수 있습니다.';
}
