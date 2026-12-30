import { SubmissionStatus, defineView, useSubmission } from '@learning/renderer-react';
import type { ComponentViewProps } from '@learning/renderer-react';
import { useId, useState } from 'react';
import type { ReactElement, SyntheticEvent } from 'react';
import { z } from 'zod';
import { multipleChoice, multipleChoiceProps } from '../multiple-choice.js';

type Props = ComponentViewProps<z.infer<typeof multipleChoiceProps>, never, undefined>;

function MultipleChoiceView({ props, submit }: Props): ReactElement {
    const [selected, setSelected] = useState<string>();
    const { state, send, clear } = useSubmission(submit);
    const grading = state.status === 'grading';

    const choose = (optionId: string): void => {
        if (grading) return;
        setSelected(optionId);
        clear();
    };
    const onSubmit = (event: SyntheticEvent): void => {
        event.preventDefault();
        if (selected !== undefined) send({ optionId: selected });
    };
    return (
        <form className="learning-choice" onSubmit={onSubmit}>
            {/* 채점 중에 disabled로 바꾸면 키보드 초점을 잃으므로 aria-disabled로 알리고 입력을 무시한다. */}
            <fieldset aria-disabled={grading}>
                <legend>{props.question}</legend>
                <Options options={props.options} selected={selected} choose={choose} />
                {/* 문제가 여러 개여도 어느 문제의 버튼과 판정인지 알 수 있게 같은 묶음에 둔다. */}
                <button type="submit" disabled={selected === undefined} aria-disabled={grading}>
                    답 제출
                </button>
                <SubmissionStatus state={state} />
            </fieldset>
        </form>
    );
}

interface OptionsProps {
    readonly options: Props['props']['options'];
    readonly selected: string | undefined;
    readonly choose: (optionId: string) => void;
}

function Options({ options, selected, choose }: OptionsProps): readonly ReactElement[] {
    const name = useId();
    return options.map(({ id, text }) => (
        <label key={id} className="learning-option">
            <input
                type="radio"
                name={name}
                value={id}
                checked={selected === id}
                onChange={() => {
                    choose(id);
                }}
            />
            <span>{text}</span>
        </label>
    ));
}

export const multipleChoiceView = defineView({
    type: multipleChoice.type,
    version: multipleChoice.version,
    props: multipleChoiceProps,
    bindings: [],
    observation: z.undefined(),
    View: MultipleChoiceView,
});
