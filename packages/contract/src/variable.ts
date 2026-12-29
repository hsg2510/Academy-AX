import type { Result } from './component.js';
import type { NumberVariable } from './lesson.js';

/**
 * 변수 값을 거부한 이유
 * - `notFinite` NaN이나 무한대다.
 * - `outOfRange` 최솟값보다 작거나 최댓값보다 크다.
 * - `offStep` 범위 안에 있지만 간격에 맞지 않는다.
 */
export type VariableRejection = 'notFinite' | 'outOfRange' | 'offStep';

/**
 * 값이 변수의 범위와 간격에 맞는지 검사한다.
 * 허용 값이면 부동소수점 오차를 없앤 값을 반환한다.
 *
 * @param variable 범위와 간격을 가진 변수 정의
 * @param value 바꾸려는 값
 */
export function normalizeVariable(
    variable: NumberVariable,
    value: number
): Result<number, VariableRejection> {
    if (!Number.isFinite(value)) return { ok: false, error: 'notFinite' };

    const { min, max, step } = variable;
    const tolerance = step * STEP_TOLERANCE;
    if (value < min - tolerance || value > max + tolerance) {
        return { ok: false, error: 'outOfRange' };
    }
    // 나머지 연산은 0.1 같은 간격에서 정상값도 거부한다. 단계 번호로 값을 다시 만들어 비교한다.
    const digits = Math.max(decimalPlaces(min), decimalPlaces(step));
    const rebuilt = min + Math.round((value - min) / step) * step;
    const normalized = Number(rebuilt.toFixed(digits)) + 0;
    return Math.abs(value - normalized) <= tolerance
        ? { ok: true, value: normalized }
        : { ok: false, error: 'offStep' };
}

/** 계산 오차로 인정할 차이. 간격에 대한 비율이다. */
const STEP_TOLERANCE = 1e-6;
/** Number.prototype.toFixed가 받는 가장 큰 자릿수 */
const MAX_FRACTION_DIGITS = 100;

/** 숫자를 정확히 적는 데 필요한 소수 자릿수. 예: 0.25는 2, 1e-10은 10 */
function decimalPlaces(value: number): number {
    const [mantissa = '', exponent = '0'] = String(value).split('e');
    const fraction = mantissa.split('.')[1]?.length ?? 0;
    return Math.min(Math.max(fraction - Number(exponent), 0), MAX_FRACTION_DIGITS);
}
