import { describeScreen } from '@learning/authoring';
import type { CopyFinding } from '@learning/authoring';
import type { AuthorLesson } from '@learning/contract';
import { useId, useRef } from 'react';
import type { ReactElement } from 'react';
import { nameItem, nameField } from '../lib/change-text';
import type { ReviewState } from '../lib/draft-state';

export interface ReviewCardProps {
    readonly review: ReviewState;
    /** 검토한 수업 */
    readonly lesson: AuthorLesson;
    /** 제안하기 전의 수업. 교사가 이미 결정했거나 새 수업이면 undefined */
    readonly before?: AuthorLesson | undefined;
    /** 정해 둔 문장만 검토하는지 여부 */
    readonly scripted: boolean;
    readonly onRetry: (lesson: AuthorLesson) => void;
    /** 고칠 요청을 입력란에 넣는다. 결정하지 않은 제안은 아직 고칠 수 없으므로 생략한다. */
    readonly onInsert?: (request: string) => void;
}

/** 문구 작성 규칙에 어긋난 문장을 알린다. 적용을 막지 않는다. */
export function ReviewCard({ review, scripted, onRetry, ...rest }: ReviewCardProps): ReactElement {
    const title = useId();
    const section = useRef<HTMLElement>(null);
    return (
        <section ref={section} className="studio-review" aria-labelledby={title} tabIndex={-1}>
            <h2 id={title}>문구 검토</h2>
            <p role="status">{summarize(review)}</p>
            {review.kind === 'failed' && (
                <button
                    type="button"
                    onClick={() => {
                        // 누른 버튼이 사라지므로 결과가 나올 자리로 초점을 옮긴다.
                        section.current?.focus();
                        onRetry(rest.lesson);
                    }}
                >
                    다시 검토
                </button>
            )}
            {review.kind === 'reviewed' && review.findings.length > 0 && (
                <Findings findings={review.findings} {...rest} />
            )}
            {scripted && (
                <p className="studio-note">AI 모델을 연결하지 않아 정해 둔 문장만 검토합니다.</p>
            )}
        </section>
    );
}

interface FindingsProps extends Pick<ReviewCardProps, 'lesson' | 'before' | 'onInsert'> {
    readonly findings: readonly CopyFinding[];
}

function Findings({ findings, lesson, before, onInsert }: FindingsProps): ReactElement {
    const kept = new Set(
        before && describeScreen(before).sentences.map((sentence) => keyOf(sentence))
    );
    return (
        <>
            <ul>
                {findings.map((finding) => (
                    <Finding
                        key={`${keyOf(finding)} ${finding.reason}`}
                        finding={finding}
                        place={placeOf(finding, lesson)}
                        unchanged={kept.has(keyOf(finding))}
                        onInsert={onInsert}
                    />
                ))}
            </ul>
            {!onInsert && (
                <p className="studio-note">
                    그대로 적용할 수 있습니다. 적용하면 문장마다 고칠 요청을 입력란에 넣는 버튼이
                    나타납니다.
                </p>
            )}
        </>
    );
}

function summarize(review: ReviewState): string {
    switch (review.kind) {
        case 'waiting': {
            return '문구를 검토하고 있습니다. 기다리지 않고 적용할 수 있습니다.';
        }
        case 'failed': {
            return '문구를 검토하지 못했습니다.';
        }
        case 'reviewed': {
            const count = review.findings.length;
            return count === 0
                ? '어긋난 문장을 찾지 못했습니다.'
                : `학생에게 맞지 않는 곳을 ${String(count)}개 찾았습니다.`;
        }
    }
}

interface FindingProps {
    readonly finding: CopyFinding;
    /** 문장의 위치. 예: `안내문 intro 문구` */
    readonly place: string;
    /** 이번 제안에서 바꾸지 않은 문장인지 여부 */
    readonly unchanged: boolean;
    readonly onInsert: ReviewCardProps['onInsert'];
}

function Finding({ finding, place, unchanged, onInsert }: FindingProps): ReactElement {
    const { text, reason, suggestion } = finding;
    const heading = useId();
    return (
        <li>
            <h3 id={heading}>{place}</h3>
            {unchanged && <p className="studio-note">이번에 바꾸지 않은 문장입니다.</p>}
            <blockquote>{text}</blockquote>
            <p>{reason}</p>
            {suggestion !== undefined && (
                <p>
                    고칠 문장: <strong>{suggestion}</strong>
                </p>
            )}
            {onInsert && (
                <button
                    type="button"
                    aria-describedby={heading}
                    onClick={() => {
                        onInsert(writeRequest(finding, place));
                    }}
                >
                    고칠 내용에 넣기
                </button>
            )}
        </li>
    );
}

function writeRequest({ reason, suggestion }: CopyFinding, place: string): string {
    return suggestion === undefined
        ? `‘${place}’ 문장을 고쳐줘. ${reason}`
        : `‘${place}’ 문장을 다음으로 바꿔줘: ${suggestion}`;
}

/** 같은 컴포넌트에 같은 문장이 있으면 순서가 바뀌어도 바꾸지 않은 문장으로 본다. */
function keyOf({ componentId, text }: Pick<CopyFinding, 'componentId' | 'text'>): string {
    return `${componentId} ${text}`;
}

function placeOf({ componentId, path }: CopyFinding, { definition }: AuthorLesson): string {
    const type = definition.components.find(({ id }) => id === componentId)?.type ?? '';
    return `${nameItem({ target: 'component', id: componentId, type })} ${nameField(path)}`;
}
