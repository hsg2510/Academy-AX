import type { ReactElement } from 'react';
import { lesson } from '../lib/lesson';
import { LessonScreen } from './lesson-screen';

export default function LearnPage(): ReactElement {
    return (
        <main>
            <LessonScreen definition={lesson.toLearner().definition} />
        </main>
    );
}
