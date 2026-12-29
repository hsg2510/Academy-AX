import { useId } from 'react';
import type { ReactElement } from 'react';
import { GRAPH_SIZE, layoutGraph, placeFormula } from './graph-layout.js';
import type { GraphInput, GraphLayout } from './graph-layout.js';
import { tickText } from './number-text.js';

export interface FormulaPart {
    readonly text: string;
    /** 생략하면 숫자나 기호로 보고 바로 세워 쓴다. */
    readonly style?: 'variable' | 'exponent';
}

export interface GraphFormula {
    /** ‘y = ’ 뒤에 올 내용 */
    readonly right: readonly FormulaPart[];
    /** 화면 낭독기가 읽을 문장 */
    readonly spoken: string;
}

interface FunctionPlotProps extends GraphInput {
    /** 그래프의 이름 */
    readonly label: string;
    readonly formula: GraphFormula;
}

/** 글자 크기 20에서 함수식이 차지하는 너비 */
const FORMULA_WIDTH = { left: 34, letter: 12 } as const;
const EXPONENT_RISE = 7;

/** 함수를 그리는 모든 화면이 쓰는 그래프. 두 축과 함수식이 항상 있다. */
export function FunctionPlot({ label, formula, ...input }: FunctionPlotProps): ReactElement {
    const spokenId = useId();
    const layout = layoutGraph(input);
    return (
        <svg
            viewBox={`0 0 ${String(GRAPH_SIZE.width)} ${String(GRAPH_SIZE.height)}`}
            role="img"
            aria-label={label}
            aria-describedby={spokenId}
        >
            <desc id={spokenId}>{formula.spoken}</desc>
            <Grid layout={layout} />
            <Axes layout={layout} />
            <Curve layout={layout} />
            <Formula parts={formula.right} layout={layout} />
        </svg>
    );
}

interface FormulaProps {
    readonly parts: readonly FormulaPart[];
    readonly layout: GraphLayout;
}

/** 선과 함께 움직이는 함수식 */
function Formula({ parts, layout }: FormulaProps): ReactElement {
    const letters = parts.reduce((total, { text }) => total + text.length, 0);
    const { left, top } = placeFormula(layout, FORMULA_WIDTH.left + FORMULA_WIDTH.letter * letters);
    return (
        <text className="learning-formula" x={left} y={top} textAnchor="middle">
            <tspan className="learning-variable">y</tspan>
            {' = '}
            {parts.map((part, index) => (
                <tspan
                    key={index}
                    className={part.style && `learning-${part.style}`}
                    dy={rise(parts[index - 1]) - rise(part)}
                >
                    {part.text}
                </tspan>
            ))}
        </text>
    );
}

/** 지수는 위로 올려 쓴다. 다음 글자는 원래 높이로 돌아온다. */
function rise(part: FormulaPart | undefined): number {
    return part?.style === 'exponent' ? EXPONENT_RISE : 0;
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

function Curve({ layout: { frame, curve, dots } }: { readonly layout: GraphLayout }): ReactElement {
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

function coordinates({ left, top }: GraphLayout['curve'][number]): string {
    return `${left.toFixed(2)},${top.toFixed(2)}`;
}
