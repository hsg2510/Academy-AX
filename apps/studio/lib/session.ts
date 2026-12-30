import { basicViews } from '@learning/components-basic/react';
import { mathViews } from '@learning/components-math/react';
import { createViewRegistry, openLessonSession } from '@learning/renderer-react';
import type { LessonSession } from '@learning/renderer-react';
import { components } from './components';

const views = createViewRegistry([...basicViews, ...mathViews]);

/** 수업을 처음 상태로 실행한다. 열 수 없으면 원인을 기록하고 undefined를 반환한다. */
export function openSession(definition: unknown): LessonSession | undefined {
    const opened = openLessonSession(definition, { components, views, onError: report });
    if (opened.ok) return opened.value;
    report(opened.error);
    return undefined;
}

function report(error: unknown): void {
    console.error(error);
}
