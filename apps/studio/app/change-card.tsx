import { compareLessons } from '@learning/authoring';
import type { AuthorLesson } from '@learning/contract';
import type { ReactElement, ReactNode } from 'react';
import { describeFields, nameItem, titleOf } from '../lib/change-text';
import type { FieldText } from '../lib/change-text';

export interface ChangeCardProps {
    /** 제안하기 전의 수업. 새 수업이면 undefined */
    readonly before: AuthorLesson | undefined;
    /** 제안한 수업 */
    readonly after: AuthorLesson;
    readonly onDecide: (decision: 'applied' | 'discarded') => void;
    /** 결정하는 버튼 위에 보여 줄 문구 검토 */
    readonly children: ReactNode;
}

/** 제안으로 바뀌는 항목과 그대로인 항목을 보여 주고 교사의 결정을 받는다. */
export function ChangeCard({ before, after, onDecide, children }: ChangeCardProps): ReactElement {
    const { changes, unchanged } = compareLessons(before?.definition, after.definition);
    return (
        <section className="studio-changes" aria-labelledby="studio-changes-title">
            <h2 id="studio-changes-title">{before ? '변경 제안' : '새 수업 제안'}</h2>
            <ul>
                {changes.map((change) => (
                    <Change
                        key={`${change.target}-${change.id}`}
                        title={titleOf(change)}
                        fields={describeFields(change, { before, after })}
                    />
                ))}
            </ul>
            {before && (
                <p className="studio-unchanged">
                    그대로인 항목: {unchanged.map((item) => nameItem(item)).join(', ') || '없음'}
                </p>
            )}
            <p className="studio-note">
                수업 검사를 통과했습니다. 정답과 해설이 맞는지는 자동으로 검토하지 않으니 적용하기
                전에 직접 확인해 주세요.
            </p>
            {children}
            <Decision onDecide={onDecide} />
        </section>
    );
}

function Decision({ onDecide }: Pick<ChangeCardProps, 'onDecide'>): ReactElement {
    return (
        <div className="studio-actions">
            <button
                type="button"
                data-primary
                onClick={() => {
                    onDecide('applied');
                }}
            >
                적용
            </button>
            <button
                type="button"
                onClick={() => {
                    onDecide('discarded');
                }}
            >
                버리기
            </button>
        </div>
    );
}

interface ChangeProps {
    readonly title: string;
    readonly fields: readonly FieldText[];
}

function Change({ title, fields }: ChangeProps): ReactElement {
    return (
        <li>
            <h3>{title}</h3>
            <dl>
                {fields.map((field) => (
                    <Field key={field.name} field={field} />
                ))}
            </dl>
        </li>
    );
}

function Field({ field: { name, before, after } }: { readonly field: FieldText }): ReactElement {
    return (
        <div>
            <dt>{name}</dt>
            <dd>
                {before !== undefined && (
                    <del>
                        <span className="studio-hidden">이전 값 </span>
                        {before}
                    </del>
                )}
                {after !== undefined && (
                    <ins>
                        <span className="studio-hidden">새 값 </span>
                        {after}
                    </ins>
                )}
            </dd>
        </div>
    );
}
