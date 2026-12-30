import { createAnswerHandler } from '@learning/answer-http';
import { findLesson } from '../../../../../lib/lessons';

interface Context {
    readonly params: Promise<{ readonly lessonId: string }>;
}

export async function POST(request: Request, { params }: Context): Promise<Response> {
    const { lessonId } = await params;
    const lesson = findLesson(lessonId);
    return lesson ? createAnswerHandler(lesson)(request) : new Response(null, { status: 404 });
}
