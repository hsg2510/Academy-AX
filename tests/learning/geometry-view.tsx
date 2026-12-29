import { SubmissionStatus, defineView, useSubmission } from '@learning/renderer-react';
import type { ComponentView, ComponentViewProps } from '@learning/renderer-react';
import { useState } from 'react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { squareProps } from './geometry.js';

const observation = z.strictObject({ area: z.number() });

type SquareProps = ComponentViewProps<
    z.infer<typeof squareProps>,
    'side',
    z.infer<typeof observation>
>;

function SquareView({
    props: { label },
    observation: { area },
    submit,
}: SquareProps): ReactElement {
    const [answer, setAnswer] = useState('');
    const { state, send } = useSubmission(submit);
    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                send({ area: Number(answer) });
            }}
        >
            <p>넓이 {area}</p>
            <label>
                {label}
                <input
                    type="number"
                    value={answer}
                    onChange={(event) => {
                        setAnswer(event.target.value);
                    }}
                />
            </label>
            <button type="submit">답 제출</button>
            <SubmissionStatus state={state} />
        </form>
    );
}

export const geometryViews: readonly ComponentView[] = [
    defineView({
        type: 'geometry.square',
        version: 1,
        props: squareProps,
        bindings: ['side'],
        observation,
        View: SquareView,
    }),
];
