/** 1 이상인 수에 표시할 소수 자릿수 */
const FRACTION_DIGITS = 3;
/** 1보다 작은 수에 표시할 유효 숫자. 자릿수로 자르면 0이 아닌 값이 0으로 보인다. */
const SIGNIFICANT_DIGITS = 3;
/** 부동소수점 계산 오차로 볼 상대 차이. 1.1의 제곱은 1.2100000000000002다. */
const CALCULATION_ERROR = 1e-9;

const formatter = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 20 });

const tickFormatter = new Intl.NumberFormat('ko-KR', {
    notation: 'compact',
    maximumSignificantDigits: 3,
});

/** 눈금의 수를 짧게 적는다. 예: 200000은 ‘20만’ */
export function tickText(value: number): string {
    return tickFormatter.format(value);
}

/** 관찰값을 화면의 글자로 바꾼다. 반올림해서 값이 달라지면 앞에 ‘약’을 붙인다. */
export function numberText(value: number): string {
    const rounded = Number(
        Math.abs(value) >= 1
            ? value.toFixed(FRACTION_DIGITS)
            : value.toPrecision(SIGNIFICANT_DIGITS)
    );
    const same = Math.abs(value - rounded) <= Math.abs(value) * CALCULATION_ERROR;
    return same ? formatter.format(rounded) : `약 ${formatter.format(rounded)}`;
}
