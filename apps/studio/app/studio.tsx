'use client';

import { validateLesson } from '@learning/contract';
import type { AuthorLesson, AuthorLessonDefinition } from '@learning/contract';
import { useReducer, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { components } from '../lib/components';
import { canSend, reduceDraft, reviewOf, startDraft } from '../lib/draft-state';
import type { DraftEvent, DraftState } from '../lib/draft-state';
import { requestProposal } from '../lib/proposal-client';
import { requestReview } from '../lib/review-client';
import { ChangeCard } from './change-card';
import type { ChangeCardProps } from './change-card';
import { ChatLog } from './chat-log';
import { Composer } from './composer';
import type { ComposerProps } from './composer';
import { Preview } from './preview';
import { ReviewCard } from './review-card';
import type { ReviewCardProps } from './review-card';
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
    const { insert, ...request } = useRequestText();
    const { lesson } = draft;
    const actions = useDraftActions(draft, dispatch);
    const decide = (type: 'applied' | 'discarded'): void => {
        dispatch({ type });
        // 누른 버튼이 사라지므로 다음에 쓸 입력란으로 초점을 옮긴다.
        request.input.current?.focus();
    };
    return (
        <aside className="studio-chat" aria-label="제작 채팅">
            <Conversation
                draft={draft}
                scripted={scripted}
                onDecide={decide}
                onRetry={actions.retryReview}
                onInsert={insert}
            />
            <Composer
                {...request}
                blocked={explainBlock(draft)}
                label={lesson ? '고칠 내용' : '만들 수업'}
                examples={lesson ? examples.edit : examples.create}
                scripted={scripted}
                onSend={actions.send}
            />
        </aside>
    );
}

interface RequestText extends Pick<ComposerProps, 'input' | 'text' | 'onText'> {
    /** 적고 있던 글을 남기고 다음 줄에 넣은 뒤 입력란으로 초점을 옮긴다. */
    readonly insert: (request: string) => void;
}

function useRequestText(): RequestText {
    const input = useRef<HTMLTextAreaElement>(null);
    const [text, setText] = useState('');
    return {
        input,
        text,
        onText: setText,
        insert: (request) => {
            setText((current) => (current.trim() === '' ? request : `${current}\n${request}`));
            input.current?.focus();
        },
    };
}

interface DraftActions {
    /** @returns 서버가 요청을 받았는지 여부 */
    readonly send: (text: string) => Promise<boolean>;
    readonly retryReview: (lesson: AuthorLesson) => void;
}

/** 서버에 제안과 검토를 요청하고 결과를 상태에 넣는다. */
function useDraftActions(
    { lesson }: DraftState,
    dispatch: (event: DraftEvent) => void
): DraftActions {
    const review = (target: AuthorLesson): void => {
        requestReview(target).then(
            (result) => {
                dispatch({ type: 'reviewed', lesson: target, result });
            },
            () => {
                dispatch({ type: 'reviewed', lesson: target, result: { kind: 'failed' } });
            }
        );
    };
    return {
        send: async (text) => {
            dispatch({ type: 'sent', text });
            const result = await requestProposal(text, lesson);
            dispatch({ type: 'replied', result });
            // 검토가 끝나기 전에도 교사가 제안을 보고 결정할 수 있게 기다리지 않는다.
            if (result.kind === 'proposal') review(result.lesson);
            return result.kind !== 'unavailable';
        },
        retryReview: (target) => {
            dispatch({ type: 'reviewing', lesson: target });
            review(target);
        },
    };
}

interface ConversationProps
    extends
        Pick<ChangeCardProps, 'onDecide'>,
        Pick<ReviewCardProps, 'scripted' | 'onRetry'>,
        Required<Pick<ReviewCardProps, 'onInsert'>> {
    readonly draft: DraftState;
}

/** 대화와 결정할 제안. 적용한 수업의 경고는 적용한 자리에 남긴다. */
function Conversation(props: ConversationProps): ReactElement {
    const { draft, onDecide, onInsert, ...options } = props;
    const { lesson, proposal, messages, appliedAt } = draft;
    const review = reviewOf(draft);
    return (
        <ChatLog
            messages={messages}
            creating={!lesson}
            noteAt={appliedAt}
            note={<AppliedReview draft={draft} onInsert={onInsert} {...options} />}
        >
            {proposal && (
                <ChangeCard before={lesson} after={proposal} onDecide={onDecide}>
                    {review && (
                        <ReviewCard
                            review={review}
                            lesson={proposal}
                            before={lesson}
                            {...options}
                        />
                    )}
                </ChangeCard>
            )}
        </ChatLog>
    );
}

/** 적용한 수업의 문구 검토. 새 제안을 결정하는 동안과 고칠 문장이 없을 때는 보여 주지 않는다. */
function AppliedReview({
    draft,
    ...options
}: Omit<ConversationProps, 'onDecide'>): ReactElement | null {
    const { lesson, proposal } = draft;
    const review = reviewOf(draft);
    if (!lesson || proposal || !review) return null;
    if (review.kind === 'reviewed' && review.findings.length === 0) return null;
    return <ReviewCard review={review} lesson={lesson} {...options} />;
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
