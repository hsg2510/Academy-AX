import type { ReactElement } from 'react';
import { FIRST_LESSON_ID } from '../lib/lessons';
import LearnLessonPage from './lessons/[lessonId]/page';

export default function LearnPage(): ReactElement {
    return <LearnLessonPage params={Promise.resolve({ lessonId: FIRST_LESSON_ID })} />;
}
