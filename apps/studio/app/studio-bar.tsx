import type { MouseEvent, ReactElement } from 'react';

export interface StudioBarProps {
    readonly title: string;
    /** 새 수업을 열면 사라지는 내용이 있는지 여부 */
    readonly unsaved: boolean;
    /** 미리보기를 처음 상태로 되돌린다. 아직 수업이 없으면 undefined이며 버튼을 모두 감춘다. */
    readonly onRestart: (() => void) | undefined;
}

export function StudioBar({ title, unsaved, onRestart }: StudioBarProps): ReactElement {
    const confirmLeave = (event: MouseEvent): void => {
        if (!unsaved) return;
        // 새 탭에서 열면 지금 화면은 그대로 남는다.
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        const message = '고친 내용은 저장되지 않아 사라집니다. 새 수업을 시작할까요?';
        if (!globalThis.confirm(message)) event.preventDefault();
    };
    return (
        <header className="studio-bar">
            <strong>Studio</strong>
            <span>{title}</span>
            {onRestart && (
                <div className="studio-actions">
                    {/* 새 수업 화면에서 눌러도 처음부터 시작하도록 페이지를 다시 불러온다. */}
                    <a href="/new" onClick={confirmLeave}>
                        새 수업
                    </a>
                    <button type="button" onClick={onRestart}>
                        새로 시작
                    </button>
                </div>
            )}
        </header>
    );
}
