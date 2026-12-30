import { Fragment, useEffect, useRef } from 'react';
import type { ReactElement, ReactNode, Ref } from 'react';
import type { ChatMessage } from '../lib/draft-state';

/** 새 메시지 위에 남길 여백(px) */
const MARGIN = 12;

export interface ChatLogProps {
    readonly messages: readonly ChatMessage[];
    /** 아직 수업이 없어 새로 만드는 중인지 여부 */
    readonly creating: boolean;
    /** 이 ID의 메시지 바로 아래에 `note`를 보여 준다. */
    readonly noteAt: number | undefined;
    /** 지난 메시지에 딸린 내용. 새 메시지가 와도 자리를 지킨다. */
    readonly note: ReactNode;
    /** 마지막 메시지 아래에 보여 줄 제안 */
    readonly children: ReactNode;
}

/** 제작 대화. 새 메시지가 오면 그 메시지부터 보이게 스크롤한다. */
export function ChatLog(props: ChatLogProps): ReactElement {
    const { messages, creating, noteAt, note, children } = props;
    const log = useRef<HTMLDivElement>(null);
    const latest = useRef<HTMLDivElement>(null);
    useEffect(() => {
        // 끝까지 내리면 긴 제안의 첫 부분이 가려진다.
        if (latest.current) log.current?.scrollTo({ top: latest.current.offsetTop - MARGIN });
    }, [messages]);
    return (
        <div className="studio-log" ref={log}>
            <p className="studio-note">
                {creating
                    ? '만들 수업을 적으면 내용을 먼저 보여 드립니다.'
                    : '고칠 내용을 적으면 바뀌는 부분을 먼저 보여 드립니다.'}{' '}
                적용한 내용은 아직 저장되지 않아 새로고침하면 사라집니다.
            </p>
            <div role="log" aria-label="제작 대화">
                {messages.map((message) => (
                    <Fragment key={message.id}>
                        <Message ref={latest} message={message} />
                        {message.id === noteAt && note}
                    </Fragment>
                ))}
            </div>
            {children}
        </div>
    );
}

interface MessageProps {
    readonly ref: Ref<HTMLDivElement>;
    readonly message: ChatMessage;
}

function Message({ ref, message }: MessageProps): ReactElement {
    const { from, text, details, failed } = message;
    return (
        <div ref={ref} className="studio-message" data-from={from} data-failed={failed}>
            <p>{text}</p>
            {details.length > 0 && (
                <ul>
                    {details.map((detail, index) => (
                        <li key={index}>{detail}</li>
                    ))}
                </ul>
            )}
        </div>
    );
}
