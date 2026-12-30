import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { findLesson, lessonIds } from '../../../lib/lessons';
import { LessonScreen } from '../../lesson-screen';

/** 등록한 수업만 연다. 다른 주소는 404로 응답한다. */
export const dynamicParams = false;

export function generateStaticParams(): { lessonId: string }[] {
    return lessonIds.map((lessonId) => ({ lessonId }));
}

interface Props {
    readonly params: Promise<{ readonly lessonId: string }>;
}

export default async function LearnLessonPage({ params }: Props): Promise<ReactElement> {
    const { lessonId } = await params;
    const lesson = findLesson(lessonId);
    if (!lesson) notFound();
    return (
        <main>
            <LessonScreen definition={lesson.toLearner().definition} />
        </main>
    );
}
