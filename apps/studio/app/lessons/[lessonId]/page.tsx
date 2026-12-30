import { connection } from 'next/server';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { findLesson } from '../../../lib/lessons';
import { listRequests } from '../../../lib/scripted-generation';
import { selectGeneration } from '../../../lib/select-generation';
import { Studio } from '../../studio';

interface Props {
    readonly params: Promise<{ readonly lessonId: string }>;
}

/** 등록한 수업만 연다. 다른 주소는 404로 응답한다. */
export default async function StudioLessonPage({ params }: Props): Promise<ReactElement> {
    // 빌드할 때 화면을 만들어 두면 실행할 때의 키와 채팅의 안내가 달라진다.
    await connection();
    const { lessonId } = await params;
    const lesson = findLesson(lessonId);
    if (!lesson) notFound();
    return (
        <Studio
            definition={lesson.definition}
            examples={{ create: [], edit: listRequests(lessonId) }}
            scripted={selectGeneration(process.env).scripted}
        />
    );
}
