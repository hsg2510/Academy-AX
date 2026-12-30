import { defineView } from '@learning/renderer-react';
import type { ComponentViewProps } from '@learning/renderer-react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { text, textProps } from '../text.js';

type Props = ComponentViewProps<z.infer<typeof textProps>, never, undefined>;

function TextView({ props }: Props): ReactElement {
    return <p className="learning-text">{props.text}</p>;
}

export const textView = defineView({
    type: text.type,
    version: text.version,
    props: textProps,
    bindings: [],
    observation: z.undefined(),
    View: TextView,
});
