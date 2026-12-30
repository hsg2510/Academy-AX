import { MAX_REQUEST_LENGTH } from '@learning/authoring';
import { useState } from 'react';
import type { KeyboardEvent, ReactElement, RefObject, SyntheticEvent } from 'react';

export interface ComposerProps {
    /** 결정이 끝난 뒤 초점을 되돌릴 입력란 */
    readonly input: RefObject<HTMLTextAreaElement | null>;
    /** 입력란의 이름. 예: `고칠 내용` */
    readonly label: string;
    /** 지금 보낼 수 없는 이유. 보낼 수 있으면 없다. */
    readonly blocked: string | undefined;
    /** 채팅에 넣을 수 있는 예시 요청 */
    readonly examples: readonly string[];
    /** 예시 요청에만 답할 수 있는지 여부 */
    readonly scripted: boolean;
    /** @returns 서버가 요청을 받았는지 여부. 받지 못했으면 입력한 글을 되돌린다. */
    readonly onSend: (text: string) => Promise<boolean>;
}

export function Composer(props: ComposerProps): ReactElement {
    const { input, label, blocked, examples, scripted } = props;
    const request = useRequest(props);
    const pick = (example: string): void => {
        request.change(example);
        input.current?.focus();
    };
    return (
        <form className="studio-composer" onSubmit={request.submit}>
            <Examples requests={examples} scripted={scripted} onPick={pick} />
            <RequestField input={input} label={label} request={request} />
            <p id="studio-request-status" role="status">
                {blocked ?? request.problem}
            </p>
            {/* disabled로 바꾸면 키보드 초점을 잃으므로 aria-disabled로 알리고 입력을 무시한다. */}
            <button type="submit" data-primary aria-disabled={blocked !== undefined}>
                보내기
            </button>
        </form>
    );
}

interface RequestFieldProps extends Pick<ComposerProps, 'input' | 'label'> {
    readonly request: RequestInput;
}

function RequestField({ input, label, request }: RequestFieldProps): ReactElement {
    return (
        <>
            <label htmlFor="studio-request">{label}</label>
            <textarea
                id="studio-request"
                ref={input}
                rows={3}
                value={request.text}
                aria-describedby="studio-request-status"
                aria-invalid={request.problem !== undefined}
                onChange={(event) => {
                    request.change(event.target.value);
                }}
                onKeyDown={request.submitOnEnter}
            />
        </>
    );
}

interface RequestInput {
    readonly text: string;
    /** 보내려던 글의 문제. 없거나 글을 고치면 undefined */
    readonly problem: string | undefined;
    readonly change: (text: string) => void;
    readonly submit: (event: SyntheticEvent) => void;
    readonly submitOnEnter: (event: KeyboardEvent) => void;
}

type RequestOptions = Pick<ComposerProps, 'label' | 'blocked' | 'onSend'>;

/** 입력한 글을 검사해 보내고, 서버가 받지 못하면 되돌린다. */
function useRequest({ label, blocked, onSend }: RequestOptions): RequestInput {
    const [text, setText] = useState('');
    const [problem, setProblem] = useState<string>();
    const send = async (): Promise<void> => {
        if (blocked !== undefined) return;
        const request = text.trim();
        const found = inspectRequest(request, label);
        setProblem(found);
        if (found !== undefined) return;
        setText('');
        const received = await onSend(request);
        // 기다리는 동안 새로 적은 글이 있으면 덮어쓰지 않는다.
        if (!received) setText((current) => (current === '' ? request : current));
    };
    const submit = (event: SyntheticEvent): void => {
        event.preventDefault();
        void send();
    };
    return {
        text,
        problem,
        change: (value) => {
            setText(value);
            setProblem(undefined);
        },
        submit,
        submitOnEnter: (event) => {
            if (isSendKey(event)) submit(event);
        },
    };
}

/** Safari는 조합을 확정하는 Enter에 `isComposing` 대신 이 `keyCode`를 넣는다. */
const COMPOSING_KEY = 229;

/** 한글을 조합하는 중에 누른 Enter는 글자를 확정하는 키이므로 보내지 않는다. */
function isSendKey({ key, shiftKey, nativeEvent }: KeyboardEvent): boolean {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari를 구별할 다른 값이 없다.
    const composing = nativeEvent.isComposing || nativeEvent.keyCode === COMPOSING_KEY;
    return key === 'Enter' && !shiftKey && !composing;
}

interface ExamplesProps extends Pick<ComposerProps, 'scripted'> {
    readonly requests: readonly string[];
    readonly onPick: (request: string) => void;
}

function Examples({ requests, scripted, onPick }: ExamplesProps): ReactElement {
    return (
        <details className="studio-examples">
            <summary>예시 요청</summary>
            {scripted && <p>AI 모델을 연결하지 않아 아래 요청에만 답합니다.</p>}
            <ul>
                {requests.map((request) => (
                    <li key={request}>
                        <button
                            type="button"
                            onClick={() => {
                                onPick(request);
                            }}
                        >
                            {request}
                        </button>
                    </li>
                ))}
            </ul>
        </details>
    );
}

/** @returns 보낼 수 없는 이유. 보낼 수 있으면 undefined */
function inspectRequest(request: string, label: string): string | undefined {
    if (request === '') return `${label}을 적어 주세요.`;
    if (request.length <= MAX_REQUEST_LENGTH) return undefined;
    return `${String(MAX_REQUEST_LENGTH)}자까지 적을 수 있습니다. 지금은 ${String(request.length)}자입니다.`;
}
