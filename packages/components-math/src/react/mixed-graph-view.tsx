import { defineView } from '@learning/renderer-react';
import type { ComponentViewProps } from '@learning/renderer-react';
import type { ReactElement } from 'react';
import { z } from 'zod';
import { evaluate, graphFunction, reachOf } from '../graph-function.js';
import type { GraphFunction } from '../graph-function.js';
import { mixedGraph, mixedGraphBindings, mixedGraphProps } from '../mixed-graph.js';
import { FormulaText } from './formula-view.js';
import { formulaOf } from './formula.js';
import { FunctionPlot } from './function-plot.js';
import type { PlotLine } from './function-plot.js';
import { numberText } from './number-text.js';

const observation = z.strictObject({
    functions: z.array(
        z.strictObject({
            function: graphFunction,
            points: z.array(z.strictObject({ x: z.number(), y: z.number() })),
        })
    ),
});

type Props = ComponentViewProps<
    z.infer<typeof mixedGraphProps>,
    string,
    z.infer<typeof observation>
>;

const FAMILY_NAMES: Readonly<Record<GraphFunction['family'], string>> = {
    linear: '일차함수',
    quadratic: '이차함수',
    exponential: '지수함수',
};

function MixedGraphView({ props, observation: { functions }, variable }: Props): ReactElement {
    const lines = functions.map(({ function: target, points }, index) => ({
        points,
        evaluate: (x: number) => evaluate(target, x),
        formula: formulaOf(target),
        series: index + 1,
    }));
    const names = new Set(functions.map(({ function: { family } }) => FAMILY_NAMES[family]));
    return (
        <figure className="learning-graph learning-graph-mixed">
            <FunctionPlot
                label={`${[...names].join(', ')}의 그래프`}
                lines={lines}
                // 계수를 바꿔도 축이 움직이지 않도록 변수의 범위 전체에서 나올 수 있는 값을 넣는다.
                reach={props.functions.flatMap((spec) =>
                    reachOf(spec, (name) => variable(name).definition, props.probes)
                )}
            />
            <ObservationTable probes={props.probes} lines={lines} />
        </figure>
    );
}

interface TableProps {
    readonly probes: readonly number[];
    readonly lines: readonly PlotLine[];
}

/** x마다 한 줄, 함수마다 한 열. 열 제목은 선과 같은 색이다. */
function ObservationTable({ probes, lines }: TableProps): ReactElement {
    return (
        <table>
            <caption>관찰값</caption>
            <thead>
                <tr>
                    <th scope="col">
                        <var>x</var>
                    </th>
                    {lines.map((line, index) => (
                        <FunctionHeader key={index} line={line} />
                    ))}
                </tr>
            </thead>
            <tbody>
                {probes.map((x, row) => (
                    // 같은 x를 두 번 관찰하는 수업도 허용하므로 순서로 구분한다.
                    <ObservationRow
                        key={row}
                        x={x}
                        values={lines.map(({ points }) => points[row]?.y)}
                    />
                ))}
            </tbody>
        </table>
    );
}

function FunctionHeader({ line }: { readonly line: PlotLine }): ReactElement {
    return (
        <th scope="col" data-series={line.series} aria-label={line.formula.spoken}>
            <FormulaText formula={line.formula} />
        </th>
    );
}

interface RowProps {
    readonly x: number;
    readonly values: readonly (number | undefined)[];
}

function ObservationRow({ x, values }: RowProps): ReactElement {
    return (
        <tr>
            <th scope="row">{numberText(x)}</th>
            {values.map((y, index) => (
                <td key={index}>{y !== undefined && <data value={y}>{numberText(y)}</data>}</td>
            ))}
        </tr>
    );
}

export const mixedGraphView = defineView({
    type: mixedGraph.type,
    version: mixedGraph.version,
    props: mixedGraphProps,
    bindings: mixedGraphBindings,
    observation,
    View: MixedGraphView,
});
