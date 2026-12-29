import type { ReactElement } from 'react';
import { lesson } from '../lib/lesson';
import { Preview } from './preview';

export default function StudioPage(): ReactElement {
    return <Preview definition={lesson.toLearner().definition} />;
}
