import type {
    GenerationContext,
    GenerationPort,
    ReviewContext,
    ReviewPort,
} from '@learning/authoring';
import { defineComponent } from '@learning/contract';
import type { AuthorLesson, LearnerLesson } from '@learning/contract';
import { createRuntime, gradeAnswer } from '@learning/runtime';
import { z } from 'zod';

const options = {
    onListenerError: (error: unknown): never => {
        throw error;
    },
};

/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- 타입 검사만으로 막히는지 확인한다. */
/** 실행하지 않는다. 잘못된 사용이 컴파일되면 `pnpm typecheck`가 실패한다. */
export function misuses(author: AuthorLesson, learner: LearnerLesson): void {
    // @ts-expect-error 정답이 든 수업은 실행할 수 없다.
    createRuntime(author, options);
    // @ts-expect-error 검증하지 않은 객체는 실행할 수 없다.
    createRuntime({ definition: learner.definition, components: learner.components }, options);
    // @ts-expect-error 학생용 수업으로는 채점할 수 없다.
    gradeAnswer(learner, 'q1', { optionId: 'up' });
    defineComponent({
        type: 'test.misuse',
        version: 1,
        description: '시험용',
        props: z.strictObject({}),
        bindings: ['side'],
        // @ts-expect-error 선언하지 않은 연결은 읽을 수 없다.
        derive: (_props, read) => read('width'),
    });
}

/** CODE-QUALITY-02 일부 요청만 처리하는 구현은 전체 포트를 대신할 수 없다. */
export function checkPorts(
    editOnly: { generate: (input: GenerationContext & { lesson: object }) => Promise<unknown> },
    emptyOnly: { review: (input: ReviewContext & { sentences: [] }) => Promise<unknown> }
): [GenerationPort, ReviewPort] {
    // @ts-expect-error 새 수업의 lesson은 null이다.
    const generation: GenerationPort = editOnly;
    // @ts-expect-error 문장이 있는 요청도 검토할 수 있어야 한다.
    const review: ReviewPort = emptyOnly;
    return [generation, review];
}
