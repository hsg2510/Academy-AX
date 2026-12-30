import type { ReactElement } from 'react';
import type { FormulaPlace } from './formula-layout.js';
import type { FormulaPart, GraphFormula } from './formula.js';
import type { GraphPosition } from './graph-layout.js';

interface PlacedFormulaProps {
    readonly formula: GraphFormula;
    readonly place: FormulaPlace;
    readonly fontSize: number;
}

/** 원래 높이에서 위로 올리는 거리. 글자 크기에 대한 비율이다. */
function rise(part: FormulaPart | undefined): number {
    return part?.style === 'exponent' ? 0.35 : 0;
}

/** 그림 안에 적는 함수식. 자기 선에서 떨어져 있으면 꼭대기까지 점선으로 잇는다. */
export function PlacedFormula({
    formula: { right },
    place: { position, leader },
    fontSize,
}: PlacedFormulaProps): ReactElement {
    return (
        <>
            {leader && <Leader ends={leader} />}
            <text
                className="learning-formula"
                x={position.left}
                y={position.top}
                textAnchor="middle"
                style={{ fontSize }}
            >
                <tspan className="learning-variable">y</tspan>
                {' = '}
                {right.map((part, index) => (
                    <tspan
                        key={index}
                        className={part.style && `learning-${part.style}`}
                        // 지수는 위로 올려 쓴다. 다음 글자는 원래 높이로 돌아온다.
                        dy={(rise(right[index - 1]) - rise(part)) * fontSize}
                    >
                        {part.text}
                    </tspan>
                ))}
            </text>
        </>
    );
}

function Leader({ ends }: { readonly ends: readonly GraphPosition[] }): ReactElement {
    const points = ends.map(({ left, top }) => `${left.toFixed(2)},${top.toFixed(2)}`);
    return <polyline className="learning-leader" points={points.join(' ')} />;
}

const TAGS = { variable: 'var', exponent: 'sup' } as const;

/** 본문이나 표에 적는 함수식 */
export function FormulaText({
    formula: { right },
}: {
    readonly formula: GraphFormula;
}): ReactElement {
    return (
        <>
            <var>y</var>
            {' = '}
            {right.map(({ text, style }, index) => {
                const Tag = style ? TAGS[style] : 'span';
                return <Tag key={index}>{text}</Tag>;
            })}
        </>
    );
}
