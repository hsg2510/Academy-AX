/** 엔진이 계산한 관찰점 */
export interface GraphPoint {
    readonly x: number;
    readonly y: number;
}

/** 그림 안의 위치. 왼쪽 위가 0이다. */
export interface GraphPosition {
    readonly left: number;
    readonly top: number;
}

export interface GraphTick {
    readonly value: number;
    /** 가로축이면 왼쪽부터, 세로축이면 위부터의 거리 */
    readonly at: number;
}

export interface GraphLayout {
    readonly frame: typeof FRAME;
    /** 두 축이 만나는 원점 */
    readonly origin: GraphPosition;
    readonly xTicks: readonly GraphTick[];
    readonly yTicks: readonly GraphTick[];
    readonly curve: readonly GraphPosition[];
    readonly dots: readonly GraphPosition[];
    /** 그림에 보이는 선에서 가장 높은 곳. 높이가 같으면 오른쪽을 고른다. */
    readonly peak: GraphPosition;
}

export interface GraphInput {
    readonly points: readonly GraphPoint[];
    /** 그릴 함수. 정의되지 않은 x에서는 유한하지 않은 수를 반환한다. */
    readonly evaluate: (x: number) => number;
    /** 관찰점 외에 세로축이 항상 포함할 y. 변수를 바꿔도 축이 움직이지 않게 할 때 쓴다. */
    readonly reach: readonly number[];
}

export const GRAPH_SIZE = { width: 400, height: 308 } as const;
/** 축 안쪽의 영역. 왼쪽과 아래쪽에는 눈금 글자, 오른쪽과 위쪽에는 축 이름을 놓을 자리를 남긴다. */
const FRAME = { left: 44, right: 368, top: 42, bottom: 278 } as const;
/** 세로축의 범위에서 관찰점 바깥에 두는 여백의 비율 */
const MARGIN = 0.1;
const CURVE_SEGMENTS = 120;
/** 이웃한 두 점의 간격을 2의 40제곱으로 나눌 때까지 좁힌다. */
const CROSSING_STEPS = 40;
const TICK_COUNT = 6;
/** 함수식과 곡선 사이의 간격 */
const LABEL_GAP = 15;
/** 세로축의 화살표와 축 이름이 차지하는 너비 */
const Y_NAME = { before: 10, after: 28 } as const;
/** 함수식의 기준선이 가로축에서 이 거리 안에 있으면 축 이름과 겹친다. */
const X_NAME = { above: 15, below: 26 } as const;

/** 함수와 관찰점을 그림 안의 위치로 바꾼다. */
export function layoutGraph({ points, evaluate, reach }: GraphInput): GraphLayout {
    const xs = points.map(({ x }) => x);
    const xMin = Math.min(0, ...xs) - 1;
    const xMax = Math.max(0, ...xs) + 1;
    const { yMin, yMax } = yRange([...points.map(({ y }) => y), ...reach]);

    const toLeft = (x: number): number =>
        FRAME.left + ((x - xMin) / (xMax - xMin)) * (FRAME.right - FRAME.left);
    const toTop = (y: number): number =>
        FRAME.bottom - ((y - yMin) / (yMax - yMin)) * (FRAME.bottom - FRAME.top);
    const place = ({ x, y }: GraphPoint): GraphPosition => ({ left: toLeft(x), top: toTop(y) });
    const curve = curveXs(xMin, xMax, xs)
        .map((x) => ({ x, y: evaluate(x) }))
        .filter(({ y }) => Number.isFinite(y));

    return {
        frame: FRAME,
        origin: place({ x: 0, y: 0 }),
        xTicks: ticks(xMin, xMax, 1).map((value) => ({ value, at: toLeft(value) })),
        yTicks: ticks(yMin, yMax, 0).map((value) => ({ value, at: toTop(value) })),
        curve: curve.map((point) => place(point)),
        dots: points.map((point) => place(point)),
        peak: place(highestPoint(curve, evaluate, { yMin, yMax })),
    };
}

interface VerticalRange {
    readonly yMin: number;
    readonly yMax: number;
}

/** 가로축이 항상 보이도록 0을 넣는다. 음수가 없으면 가로축이 그림의 맨 아래에 온다. */
function yRange(values: readonly number[]): VerticalRange {
    const low = Math.min(0, ...values);
    const high = Math.max(0, ...values);
    const margin = (high - low || 1) * MARGIN;
    return { yMin: low < 0 ? low - margin : 0, yMax: high + margin };
}

/** 선이 그림 위로 나가면 나가는 곳, 아니면 보이는 점 가운데 가장 높은 곳이다. */
function highestPoint(
    curve: readonly GraphPoint[],
    evaluate: GraphInput['evaluate'],
    { yMin, yMax }: VerticalRange
): GraphPoint {
    const visible = curve.flatMap((point, index) => {
        const inside = point.y >= yMin && point.y <= yMax ? [point] : [];
        const next = curve[index + 1];
        if (!next || point.y > yMax === next.y > yMax) return inside;
        return [...inside, { x: crossing(evaluate, yMax, [point.x, next.x]), y: yMax }];
    });
    let highest: GraphPoint = { x: 0, y: yMin };
    for (const point of visible) if (point.y >= highest.y) highest = point;
    return highest;
}

/** 두 x 사이에서 함수가 y와 만나는 곳을 이분법으로 찾는다. */
function crossing(
    evaluate: GraphInput['evaluate'],
    y: number,
    [from, to]: readonly [number, number]
): number {
    const startsAbove = evaluate(from) > y;
    let [near, far] = [from, to];
    for (let step = 0; step < CROSSING_STEPS; step += 1) {
        const middle = (near + far) / 2;
        if (evaluate(middle) > y === startsAbove) near = middle;
        else far = middle;
    }
    return far;
}

/** 함수식의 아래쪽 가운데 위치. 선 꼭대기 위에 두되 그림 밖이나 축 이름과 겹치는 곳은 피한다. */
export function placeFormula({ frame, peak, origin }: GraphLayout, width: number): GraphPosition {
    const half = width / 2;
    const top = peak.top - LABEL_GAP;
    if (peak.left < origin.left) {
        const limit = origin.left - Y_NAME.before - half;
        return { left: Math.max(half, Math.min(peak.left, limit)), top };
    }
    const besideName = top > origin.top - X_NAME.above && top < origin.top + X_NAME.below;
    const limit = (besideName ? frame.right : GRAPH_SIZE.width) - half;
    return { left: Math.min(limit, Math.max(peak.left, origin.left + Y_NAME.after + half)), top };
}

/** 곡선이 관찰점을 정확히 지나도록 같은 간격의 x에 관찰할 x를 끼워 넣는다. */
function curveXs(min: number, max: number, probes: readonly number[]): readonly number[] {
    const even = Array.from(
        { length: CURVE_SEGMENTS + 1 },
        (_, index) => min + ((max - min) * index) / CURVE_SEGMENTS
    );
    return [...new Set([...even, ...probes])].toSorted((a, b) => a - b);
}

/** 1, 2, 5에 10의 거듭제곱을 곱한 간격 가운데 눈금이 TICK_COUNT개 이하인 가장 작은 간격을 쓴다. */
function ticks(min: number, max: number, smallestStep: number): readonly number[] {
    const rough = Math.max((max - min) / TICK_COUNT, smallestStep);
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = ([1, 2, 5].find((multiple) => multiple * power >= rough) ?? 10) * power;
    const first = Math.ceil(min / step);
    const count = Math.floor(max / step) - first + 1;
    // 소수 간격에서 0.30000000000000004 같은 눈금이 나오지 않게 정리한다. -0은 0으로 바꾼다.
    return Array.from(
        { length: count },
        (_, index) => Number(((first + index) * step).toPrecision(12)) + 0
    );
}
