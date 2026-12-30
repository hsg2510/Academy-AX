import type { ReactElement } from 'react';
import { FIRST_LESSON_ID } from '../lib/lessons';
import StudioLessonPage from './lessons/[lessonId]/page';

export default function StudioPage(): ReactElement {
    return <StudioLessonPage params={Promise.resolve({ lessonId: FIRST_LESSON_ID })} />;
}
