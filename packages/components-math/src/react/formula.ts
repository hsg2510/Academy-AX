import type { GraphFunction } from '../graph-function.js';
import { numberText } from './number-text.js';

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

const X: FormulaPart = { text: 'x', style: 'variable' };

/** 함수를 교과서 표기로 적는다. 0인 항과 1인 계수는 적지 않는다. */
export function formulaOf(target: GraphFunction): GraphFormula {
    switch (target.family) {
        case 'linear': {
            return polynomial([
                { coefficient: target.a, power: 1 },
                { coefficient: target.b, power: 0 },
            ]);
        }
        case 'quadratic': {
            return polynomial([
                { coefficient: target.a, power: 2 },
                { coefficient: target.b, power: 1 },
                { coefficient: target.c, power: 0 },
            ]);
        }
        case 'exponential': {
            const text = numberText(target.base);
            return {
                right: [{ text }, { text: 'x', style: 'exponent' }],
                spoken: `y는 ${text}의 x제곱`,
            };
        }
    }
}

interface Term {
    readonly coefficient: number;
    readonly power: 0 | 1 | 2;
}

function polynomial(terms: readonly Term[]): GraphFormula {
    const written = terms.filter(({ coefficient }) => coefficient !== 0);
    if (written.length === 0) return { right: [{ text: '0' }], spoken: 'y는 0' };
    return {
        right: written
            .flatMap((term, index) => [{ text: signOf(term, index) }, ...termParts(term)])
            .filter(({ text }) => text !== ''),
        spoken: `y는 ${written.map((term, index) => spokenSign(term, index) + spokenTerm(term)).join(' ')}`,
    };
}

function signOf({ coefficient }: Term, index: number): string {
    if (index === 0) return coefficient < 0 ? '-' : '';
    return coefficient < 0 ? ' - ' : ' + ';
}

function spokenSign({ coefficient }: Term, index: number): string {
    if (index === 0) return coefficient < 0 ? '마이너스 ' : '';
    return coefficient < 0 ? '빼기 ' : '더하기 ';
}

function termParts({ coefficient, power }: Term): readonly FormulaPart[] {
    const size = Math.abs(coefficient);
    if (power === 0) return [{ text: numberText(size) }];
    const factor = size === 1 ? [] : [{ text: numberText(size) }];
    return power === 1 ? [...factor, X] : [...factor, X, { text: '2', style: 'exponent' }];
}

function spokenTerm({ coefficient, power }: Term): string {
    const size = Math.abs(coefficient);
    const text = numberText(size);
    switch (power) {
        case 0: {
            return text;
        }
        case 1: {
            return size === 1 ? 'x' : `${text}x`;
        }
        case 2: {
            // ‘2x제곱’은 2의 x제곱으로 들릴 수 있다.
            return size === 1 ? 'x의 제곱' : `${text} 곱하기 x의 제곱`;
        }
    }
}
