import { defineView } from '@learning/renderer-react';
import type { ComponentViewProps } from '@learning/renderer-react';
import { useId } from 'react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { slider, sliderProps } from '../slider.js';

type Props = ComponentViewProps<z.infer<typeof sliderProps>, 'value', undefined>;

function SliderView({ props, variable }: Props): ReactElement {
    const id = useId();
    const { definition, value, change } = variable('value');
    const { min, max, step } = definition;
    return (
        <div className="learning-slider">
            <label htmlFor={id}>{props.label}</label>
            <output htmlFor={id}>{value}</output>
            <input
                id={id}
                type="range"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(event) => {
                    change(event.target.valueAsNumber);
                }}
            />
            <span className="learning-slider-limits" aria-hidden="true">
                <span>{min}</span>
                <span>{max}</span>
            </span>
        </div>
    );
}

export const sliderView = defineView({
    type: slider.type,
    version: slider.version,
    props: sliderProps,
    bindings: ['value'],
    observation: z.undefined(),
    View: SliderView,
});
