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

/** 축 안쪽의 영역 */
export interface GraphFrame {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/** 선 하나와 그 위의 관찰점 */
export interface LineLayout {
    readonly curve: readonly GraphPosition[];
    readonly dots: readonly GraphPosition[];
    /** 그림에 보이는 선에서 가장 높은 곳. 높이가 같으면 오른쪽을 고른다. */
    readonly peak: GraphPosition;
}

export interface GraphLayout {
    readonly size: { readonly width: number; readonly height: number };
    readonly frame: GraphFrame;
    /** 두 축이 만나는 원점 */
    readonly origin: GraphPosition;
    readonly xTicks: readonly GraphTick[];
    readonly yTicks: readonly GraphTick[];
    /** 받은 선과 순서가 같다. */
    readonly lines: readonly LineLayout[];
}

export interface GraphLine {
    readonly points: readonly GraphPoint[];
    /** 그릴 함수. 정의되지 않은 x에서는 유한하지 않은 수를 반환한다. */
    readonly evaluate: (x: number) => number;
}

export interface GraphInput {
    /** 한 좌표평면에 함께 그릴 선 */
    readonly lines: readonly GraphLine[];
    /** 관찰점 외에 세로축이 항상 포함할 y. 변수를 바꿔도 축이 움직이지 않게 할 때 쓴다. */
    readonly reach: readonly number[];
}

const SIZE = { width: 400, height: 308 } as const;
/** 축 안쪽의 영역. 왼쪽과 아래쪽에는 눈금 글자, 오른쪽과 위쪽에는 축 이름을 놓을 자리를 남긴다. */
const FRAME = { left: 44, right: 368, top: 42, bottom: 278 } as const;
/** 선이 둘 이상이면 위쪽에 함수식을 한 줄 더 놓을 자리를 둔다. */
const EXTRA_ROW = 24;
/** 세로축의 범위에서 관찰점 바깥에 두는 여백의 비율 */
const MARGIN = 0.1;
const CURVE_SEGMENTS = 120;
/** 이웃한 두 점의 간격을 2의 40제곱으로 나눌 때까지 좁힌다. */
const CROSSING_STEPS = 40;
const TICK_COUNT = 6;

/** 여러 함수와 관찰점을 한 그림 안의 위치로 바꾼다. */
export function layoutGraph({ lines, reach }: GraphInput): GraphLayout {
    const extra = lines.length > 1 ? EXTRA_ROW : 0;
    const frame = { ...FRAME, top: FRAME.top + extra, bottom: FRAME.bottom + extra };
    const points = lines.flatMap((line) => line.points);
    const xs = points.map(({ x }) => x);
    const range = {
        xMin: Math.min(0, ...xs) - 1,
        xMax: Math.max(0, ...xs) + 1,
        ...yRange([...points.map(({ y }) => y), ...reach]),
    };
    const place = createScale(frame, range);
    const curve = curveXs(range.xMin, range.xMax, xs);

    return {
        size: { width: SIZE.width, height: SIZE.height + extra },
        frame,
        origin: place({ x: 0, y: 0 }),
        xTicks: ticks(range.xMin, range.xMax, 1).map((value) => ({
            value,
            at: place({ x: value, y: 0 }).left,
        })),
        yTicks: ticks(range.yMin, range.yMax, 0).map((value) => ({
            value,
            at: place({ x: 0, y: value }).top,
        })),
        lines: lines.map((line) => layoutLine(line, curve, { range, place })),
    };
}

interface GraphRange extends VerticalRange {
    readonly xMin: number;
    readonly xMax: number;
}

type Place = (point: GraphPoint) => GraphPosition;

function createScale(frame: GraphFrame, { xMin, xMax, yMin, yMax }: GraphRange): Place {
    return ({ x, y }) => ({
        left: frame.left + ((x - xMin) / (xMax - xMin)) * (frame.right - frame.left),
        top: frame.bottom - ((y - yMin) / (yMax - yMin)) * (frame.bottom - frame.top),
    });
}

function layoutLine(
    { points, evaluate }: GraphLine,
    xs: readonly number[],
    { range, place }: { readonly range: VerticalRange; readonly place: Place }
): LineLayout {
    const curve = xs.map((x) => ({ x, y: evaluate(x) })).filter(({ y }) => Number.isFinite(y));
    return {
        curve: curve.map((point) => place(point)),
        dots: points.map((point) => place(point)),
        peak: place(highestPoint(curve, evaluate, range)),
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
    evaluate: GraphLine['evaluate'],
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
    evaluate: GraphLine['evaluate'],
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
