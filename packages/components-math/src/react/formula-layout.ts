import type { GraphFormula } from './formula.js';
import type { GraphLayout, GraphPosition, LineLayout } from './graph-layout.js';

/** 함수식 하나가 차지하는 크기 */
export interface FormulaSize {
    readonly width: number;
    readonly fontSize: number;
}

/** 그림 안의 사각형 영역 */
export interface Box {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
}

/** 함수식의 자리 */
export interface FormulaPlace {
    /** 함수식의 가운데와 글자 기준선 */
    readonly position: GraphPosition;
    /** 자기 선 옆에 놓지 못했을 때 함수식과 꼭대기를 잇는 선의 양 끝 */
    readonly leader?: readonly [GraphPosition, GraphPosition];
}

/** 함수식과 곡선 사이의 간격 */
const LABEL_GAP = 15;
/** 세로축의 화살표와 축 이름이 차지하는 너비 */
const Y_NAME = { before: 10, after: 28 } as const;
/** 함수식의 기준선이 가로축에서 이 거리 안에 있으면 축 이름과 겹친다. */
const X_NAME = { above: 15, below: 26 } as const;
/** 글자 크기에 대한 비율. 위로 올려 쓴 지수와 글자의 테두리까지 포함한다. */
const TEXT = { above: 1.25, below: 0.4 } as const;
/** 글자 크기에 대한 너비의 비율. ‘y = ’와 글자의 테두리, 글자 하나, 빈칸이나 소수점, 위로 올려 쓴 지수 */
const WIDTH = { left: 2, letter: 0.6, narrow: 0.3, exponent: 0.45 } as const;
const DOT_RADIUS = 8;
/** 빈자리를 찾을 때 옮겨 보는 간격 */
const STEP = { x: 8, y: 6 } as const;
/** 꼭대기에서 이 거리 안에서는 다른 선보다 자기 선에 가까운 자리를 먼저 고른다. */
const NEARBY = 90;
/** 두 선이 겹치는 곳에서는 거리의 차이가 이보다 작으면 같은 거리로 본다. */
const SAME_DISTANCE = 2;
/** 선보다 아래에 놓은 함수식은 꼭대기에서 멀어 보인다. 같은 거리면 위쪽을 고른다. */
const BELOW_PENALTY = 2;

/**
 * 선마다 함수식을 놓을 자리를 정한다. 꼭대기 위에서 시작해 가까운 빈자리를 찾는다.
 * 함수식은 서로 겹치지 않고 축 이름과도 겹치지 않는다. 다른 선은 피할 자리가 없을 때만 가린다.
 * 다른 선에 더 가까운 자리에 놓으면 자기 선의 꼭대기와 잇는 선을 함께 반환한다.
 *
 * @param sizes 함수식의 크기. `layout.lines`와 순서와 개수가 같다.
 */
export function placeFormulas(
    layout: GraphLayout,
    sizes: readonly FormulaSize[]
): readonly FormulaPlace[] {
    const occupied = [...axisNameBoxes(layout)];
    const places = new Map<number, FormulaPlace>();
    const highestFirst = [...layout.lines.entries()].toSorted(
        ([, a], [, b]) => a.peak.top - b.peak.top
    );
    for (const [index, line] of highestFirst) {
        const size = sizes[index] ?? { width: 0, fontSize: 0 };
        const start = abovePeak(layout, line, size.width);
        // 선이 하나이면 abovePeak가 피하는 것 외에 겹칠 글자가 없다.
        const place =
            layout.lines.length === 1
                ? { position: start }
                : findSpace(layout, occupied, { start, size, line });
        places.set(index, place);
        occupied.push(formulaBox(place.position, size), ...leaderMarks(place.leader));
    }
    return layout.lines.flatMap((_, index) => places.get(index) ?? []);
}

/** 글꼴을 재지 않고 어림한 함수식의 너비 */
export function formulaWidth({ right }: GraphFormula, fontSize: number): number {
    let total: number = WIDTH.left;
    for (const { text, style } of right) {
        const wide = text.replaceAll(/[ .]/gu, '').length;
        total += wide * (style === 'exponent' ? WIDTH.exponent : WIDTH.letter);
        total += (text.length - wide) * WIDTH.narrow;
    }
    return total * fontSize;
}

/** 함수식의 글자가 차지하는 영역 */
export function formulaBox({ left, top }: GraphPosition, { width, fontSize }: FormulaSize): Box {
    return {
        left: left - width / 2,
        right: left + width / 2,
        top: top - fontSize * TEXT.above,
        bottom: top + fontSize * TEXT.below,
    };
}

/** 축의 화살표와 이름이 차지하는 영역 */
export function axisNameBoxes({ frame, origin }: GraphLayout): readonly Box[] {
    return [
        {
            left: frame.right + 2,
            right: frame.right + 32,
            top: origin.top - 12,
            bottom: origin.top + 12,
        },
        {
            left: origin.left - 6,
            right: origin.left + 25,
            top: frame.top - 25,
            bottom: frame.top,
        },
    ];
}

export function overlaps(a: Box, b: Box): boolean {
    return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** 선 꼭대기의 바로 위. 그림 밖이나 축 이름과 겹치는 곳은 옆으로 피한다. */
function abovePeak(
    { size, frame, origin }: GraphLayout,
    { peak }: LineLayout,
    width: number
): GraphPosition {
    const half = width / 2;
    const top = peak.top - LABEL_GAP;
    if (peak.left < origin.left) {
        const limit = origin.left - Y_NAME.before - half;
        return { left: Math.max(half, Math.min(peak.left, limit)), top };
    }
    const besideName = top > origin.top - X_NAME.above && top < origin.top + X_NAME.below;
    const limit = (besideName ? frame.right : size.width) - half;
    return { left: Math.min(limit, Math.max(peak.left, origin.left + Y_NAME.after + half)), top };
}

interface Placement {
    readonly start: GraphPosition;
    readonly size: FormulaSize;
    readonly line: LineLayout;
}

function findSpace(
    layout: GraphLayout,
    occupied: readonly Box[],
    { start, size, line }: Placement
): FormulaPlace {
    const isFree = (boxes: readonly Box[], box: Box): boolean =>
        boxes.every((other) => !overlaps(box, other));
    const free = candidates(layout, { start, size })
        .map((position) => ({ position, box: formulaBox(position, size) }))
        .filter(({ box }) => isFree(occupied, box));
    const marks = drawnMarks(layout);
    const clear = free.filter(({ box }) => isFree(marks, box));
    const beside = clear.find(
        ({ position: { left, top }, box }) =>
            Math.hypot(left - start.left, top - start.top) <= NEARBY && isNearest(layout, line, box)
    );
    if (beside) return { position: beside.position };

    const linked = [...clear, ...free].find(({ box }) =>
        leaderMarks(leaderTo(line.peak, box)).every((mark) => isFree(occupied, mark))
    );
    if (linked) return { position: linked.position, leader: leaderTo(line.peak, linked.box) };
    return { position: free[0]?.position ?? start };
}

/** 함수식에서 꼭대기에 가장 가까운 곳과 꼭대기 */
function leaderTo(peak: GraphPosition, box: Box): readonly [GraphPosition, GraphPosition] {
    const from = {
        left: Math.min(Math.max(peak.left, box.left), box.right),
        top: Math.min(Math.max(peak.top, box.top), box.bottom),
    };
    return [from, peak];
}

/** 잇는 선이 지나는 영역. 양 끝 사이를 작은 사각형으로 나눈다. */
function leaderMarks(leader: FormulaPlace['leader']): readonly Box[] {
    if (!leader) return [];
    const [from, to] = leader;
    const count = Math.ceil(Math.hypot(to.left - from.left, to.top - from.top) / 4) + 1;
    return Array.from({ length: count }, (_, index) => {
        const ratio = index / count;
        return around(
            {
                left: from.left + (to.left - from.left) * ratio,
                top: from.top + (to.top - from.top) * ratio,
            },
            1
        );
    });
}

/** 이 자리에서 가장 가까운 선이 함수식의 선인지 확인한다. */
export function isNearest({ frame, lines }: GraphLayout, line: LineLayout, box: Box): boolean {
    const distanceTo = ({ curve }: LineLayout): number =>
        Math.min(
            ...curve
                .filter(({ top }) => top >= frame.top && top <= frame.bottom)
                .map(({ left, top }) =>
                    Math.hypot(
                        Math.max(box.left - left, left - box.right, 0),
                        Math.max(box.top - top, top - box.bottom, 0)
                    )
                )
        );
    const own = distanceTo(line);
    return lines.every((other) => own <= distanceTo(other) + SAME_DISTANCE);
}

/** 꼭대기 위와 그림 전체의 격자점을 꼭대기에서 가까운 순서로 나열한다. */
function candidates(
    { size: { width }, frame }: GraphLayout,
    { start, size }: Omit<Placement, 'line'>
): readonly GraphPosition[] {
    const half = size.width / 2;
    const lefts = range(frame.left + half, width - half, STEP.x);
    const tops = range(
        size.fontSize * TEXT.above,
        frame.bottom - size.fontSize * TEXT.below,
        STEP.y
    );
    const distance = ({ left, top }: GraphPosition): number => {
        const down = top - start.top;
        return Math.hypot(left - start.left, down > 0 ? down * BELOW_PENALTY : down);
    };
    const inside = formulaBox(start, size).top >= 0 ? [start] : [];
    return [...inside, ...lefts.flatMap((left) => tops.map((top) => ({ left, top })))].toSorted(
        (a, b) => distance(a) - distance(b)
    );
}

function range(from: number, to: number, step: number): readonly number[] {
    const count = Math.max(Math.floor((to - from) / step), 0) + 1;
    return Array.from({ length: count }, (_, index) => from + index * step);
}

/** 그림에 보이는 선과 관찰점이 차지하는 영역 */
function drawnMarks({ frame, lines }: GraphLayout): readonly Box[] {
    return lines.flatMap(({ curve, dots }) => [
        ...curve
            .filter(({ top }) => top >= frame.top && top <= frame.bottom)
            .map((point) => around(point, 2)),
        ...dots.map((dot) => around(dot, DOT_RADIUS)),
    ]);
}

function around({ left, top }: GraphPosition, radius: number): Box {
    return {
        left: left - radius,
        right: left + radius,
        top: top - radius,
        bottom: top + radius,
    };
}
