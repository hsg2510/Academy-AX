import { createAnswerHandler } from '@learning/answer-http';
import { lesson } from '../../../lib/lesson';

export const POST = createAnswerHandler(lesson);
