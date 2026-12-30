import { useId } from 'react';
import type { ReactElement } from 'react';
import { formulaWidth, placeFormulas } from './formula-layout.js';
import { PlacedFormula } from './formula-view.js';
import type { GraphFormula } from './formula.js';
import { layoutGraph } from './graph-layout.js';
import type {
    GraphFrame,
    GraphInput,
    GraphLayout,
    GraphLine,
    GraphPosition,
    LineLayout,
} from './graph-layout.js';
import { tickText } from './number-text.js';

/** 한 좌표평면에 그릴 선 하나. 함수식을 빠뜨릴 수 없다. */
export interface PlotLine extends GraphLine {
    readonly formula: GraphFormula;
    /** 선의 색을 고르는 번호. 1부터 4까지다. 생략하면 기본색으로 그린다. */
    readonly series?: number;
}

interface FunctionPlotProps extends GraphInput {
    /** 그래프의 이름 */
    readonly label: string;
    readonly lines: readonly PlotLine[];
}

/** 선이 둘 이상이면 함수식이 서로를 밀어내지 않도록 작게 쓴다. */
const FONT_SIZE = { single: 20, several: 17 } as const;

/** 함수를 그리는 모든 화면이 쓰는 그래프. 두 축이 항상 있고 선마다 함수식이 있다. */
export function FunctionPlot({ label, lines, reach }: FunctionPlotProps): ReactElement {
    const spokenId = useId();
    const layout = layoutGraph({ lines, reach });
    const { width, height } = layout.size;
    return (
        <svg
            viewBox={`0 0 ${String(width)} ${String(height)}`}
            role="img"
            aria-label={label}
            aria-describedby={spokenId}
        >
            <desc id={spokenId}>{lines.map(({ formula }) => formula.spoken).join(', ')}</desc>
            <Grid layout={layout} />
            <Axes layout={layout} />
            {layout.lines.map((line, index) => (
                <g key={index} data-series={lines[index]?.series}>
                    <Curve line={line} frame={layout.frame} />
                </g>
            ))}
            {/* 다른 선에 가려지지 않도록 함수식을 모두 마지막에 그린다. */}
            <Formulas lines={lines} layout={layout} />
        </svg>
    );
}

interface FormulasProps {
    readonly lines: readonly PlotLine[];
    readonly layout: GraphLayout;
}

/** 선과 함께 움직이는 함수식 */
function Formulas({ lines, layout }: FormulasProps): ReactElement {
    const fontSize = lines.length > 1 ? FONT_SIZE.several : FONT_SIZE.single;
    const sizes = lines.map(({ formula }) => ({
        width: formulaWidth(formula, fontSize),
        fontSize,
    }));
    const places = placeFormulas(layout, sizes);
    return (
        <>
            {places.map((place, index) => {
                const line = lines[index];
                return (
                    line && (
                        <g key={index} data-series={line.series}>
                            <PlacedFormula
                                formula={line.formula}
                                place={place}
                                fontSize={fontSize}
                            />
                        </g>
                    )
                );
            })}
        </>
    );
}

function Grid({ layout }: { readonly layout: GraphLayout }): ReactElement {
    const { left, right, top, bottom } = layout.frame;
    return (
        <>
            {layout.xTicks.map(({ value, at }) => (
                <g key={value}>
                    <line className="learning-grid" x1={at} x2={at} y1={top} y2={bottom} />
                    <text x={at} y={bottom + 18} textAnchor="middle">
                        {tickText(value)}
                    </text>
                </g>
            ))}
            {layout.yTicks.map(({ value, at }) => (
                <g key={value}>
                    <line className="learning-grid" x1={left} x2={right} y1={at} y2={at} />
                    <text x={left - 8} y={at + 4} textAnchor="end">
                        {tickText(value)}
                    </text>
                </g>
            ))}
        </>
    );
}

/** 원점을 지나는 두 축. 끝의 화살표는 축이 양의 방향으로 계속된다는 표시다. */
function Axes({ layout: { frame, origin } }: { readonly layout: GraphLayout }): ReactElement {
    const right = frame.right + 12;
    const top = frame.top - 12;
    return (
        <g className="learning-axis">
            <line x1={frame.left} x2={right - 8} y1={origin.top} y2={origin.top} />
            <path d={`M${String(right)} ${String(origin.top)}l-10 -5v10z`} />
            <text x={right + 9} y={origin.top + 5} textAnchor="middle">
                x
            </text>
            <line x1={origin.left} x2={origin.left} y1={frame.bottom} y2={top + 8} />
            <path d={`M${String(origin.left)} ${String(top)}l-5 10h10z`} />
            <text x={origin.left + 16} y={top + 5} textAnchor="middle">
                y
            </text>
        </g>
    );
}

interface CurveProps {
    readonly line: LineLayout;
    readonly frame: GraphFrame;
}

function Curve({ line: { curve, dots }, frame }: CurveProps): ReactElement {
    const { left, top } = frame;
    const width = frame.right - left;
    const height = frame.bottom - top;
    return (
        <>
            {/* 안쪽 svg는 범위를 벗어난 곡선을 잘라 낸다. */}
            <svg
                x={left}
                y={top}
                width={width}
                height={height}
                viewBox={[left, top, width, height].join(' ')}
            >
                <polyline
                    className="learning-curve"
                    points={curve.map((point) => coordinates(point)).join(' ')}
                />
            </svg>
            {dots.map((dot, index) => (
                <circle key={index} className="learning-dot" cx={dot.left} cy={dot.top} r={5.5} />
            ))}
        </>
    );
}

function coordinates({ left, top }: GraphPosition): string {
    return `${left.toFixed(2)},${top.toFixed(2)}`;
}
