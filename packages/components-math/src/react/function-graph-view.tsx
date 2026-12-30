import { defineView } from '@learning/renderer-react';
import type { ComponentViewProps } from '@learning/renderer-react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { exponential, functionGraph, functionGraphProps } from '../function-graph.js';
import { formulaOf } from './formula.js';
import { FunctionPlot } from './function-plot.js';
import type { GraphPoint } from './graph-layout.js';
import { numberText } from './number-text.js';

const observation = z.strictObject({
    points: z.array(z.strictObject({ x: z.number(), y: z.number() })),
});

type Props = ComponentViewProps<
    z.infer<typeof functionGraphProps>,
    'base',
    z.infer<typeof observation>
>;

function FunctionGraphView({ observation: { points }, variable }: Props): ReactElement {
    const { value: base, definition } = variable('base');
    const text = numberText(base);
    return (
        <figure className="learning-graph">
            <FunctionPlot
                label={`밑이 ${text}인 지수함수의 그래프`}
                lines={[
                    {
                        points,
                        evaluate: (x) => exponential(base, x),
                        formula: formulaOf({ family: 'exponential', base }),
                    },
                ]}
                // 밑을 바꿔도 축이 움직이지 않도록 가장 큰 밑의 값까지 넣는다.
                // 모든 지수함수가 지나는 (0, 1)도 항상 보여 준다.
                reach={[1, ...points.map(({ x }) => exponential(definition.max, x))]}
            />
            <ObservationTable points={points} />
        </figure>
    );
}

function ObservationTable({ points }: { readonly points: readonly GraphPoint[] }): ReactElement {
    return (
        <table>
            <caption>관찰값</caption>
            <thead>
                <tr>
                    <th scope="col">x</th>
                    <th scope="col">y</th>
                </tr>
            </thead>
            <tbody>
                {points.map(({ x, y }, index) => (
                    // 같은 x를 두 번 관찰하는 수업도 허용하므로 순서로 구분한다.
                    <tr key={index}>
                        <th scope="row">{numberText(x)}</th>
                        <td>
                            <data value={y}>{numberText(y)}</data>
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

export const functionGraphView = defineView({
    type: functionGraph.type,
    version: functionGraph.version,
    props: functionGraphProps,
    bindings: ['base'],
    observation,
    View: FunctionGraphView,
});
