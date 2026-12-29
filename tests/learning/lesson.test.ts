import { basicPlugin } from '@learning/components-basic';
import { createRegistry, openLearnerLesson, validateLesson } from '@learning/contract';
import { gradeAnswer } from '@learning/runtime';
import { describe, expect, it } from 'vitest';
import {
    change,
    exampleLesson,
    failingNode,
    problems,
    registry,
    reopen,
    start,
    valid,
} from './fixture.js';

const item = (componentId: string) => ({ componentId, key: {}, hints: [], explanation: '설명' });
const base = { id: 'base', type: 'number', initial: 2, min: 1.2, max: 4, step: 0.1 };
const slider = { type: 'basic.slider', version: 1, props: { label: '밑' } };

describe('수업 검증', () => {
    it.each([
        ['문자열', 'lesson', ' malformed'],
        ['정의에 없는 속성', change(['memo'], '메모'), 'memo malformed'],
        ['잘못된 ID', change(['id'], '수업 1'), 'id malformed'],
        ['형식 버전', change(['schemaVersion'], 3), 'schemaVersion unsupportedSchemaVersion'],
        [
            '컴포넌트 ID 중복',
            change(['components', 3], { ...slider, id: 'q1', bindings: { value: 'base' } }),
            'components.3.id duplicateId',
        ],
        ['변수 ID 중복', change(['variables', 1], base), 'variables.1.id duplicateId'],
        [
            '모르는 타입',
            change(['components', 0, 'type'], 'math.unknown'),
            'components.0.type unknownComponentType',
        ],
        [
            '지원하지 않는 버전',
            change(['components', 0, 'version'], 2),
            'components.0.version unsupportedComponentVersion',
        ],
        [
            '함수 종류',
            change(['components', 0, 'props', 'family'], 'log'),
            'components.0.props.family invalidProps',
        ],
        [
            '연결 누락',
            change(['components', 0, 'bindings', 'base']),
            'components.0.bindings.base missingBinding',
        ],
        [
            '모르는 연결',
            change(['components', 0, 'bindings', 'rate'], 'base'),
            'components.0.bindings.rate unknownBinding',
        ],
        [
            '없는 변수에 연결',
            change(['components', 0, 'bindings', 'base'], 'rate'),
            'components.0.bindings.base unknownVariable',
        ],
        ['뒤집힌 범위', change(['variables', 0, 'min'], 5), 'variables.0 invalidVariable'],
        ['간격 0', change(['variables', 0, 'step'], 0), 'variables.0 invalidVariable'],
        [
            '간격에 맞지 않는 초깃값',
            change(['variables', 0, 'initial'], 2.05),
            'variables.0.initial invalidVariable',
        ],
        [
            '간격에 맞지 않는 최댓값',
            change(['variables', 0, 'max'], 4.05),
            'variables.0.max invalidVariable',
        ],
        ['평가 누락', change(['assessment'], []), 'components.2 missingAssessment'],
        [
            '문제가 아닌 컴포넌트의 평가',
            change(['assessment', 1], item('plot')),
            'assessment.1.componentId unexpectedAssessment',
        ],
        [
            '없는 컴포넌트의 평가',
            change(['assessment', 1], item('q9')),
            'assessment.1.componentId unexpectedAssessment',
        ],
        [
            '평가 중복',
            change(['assessment', 1], item('q1')),
            'assessment.1.componentId duplicateId',
        ],
        [
            '없는 선택지를 정답으로 지정',
            change(['assessment', 0, 'key', 'correctOptionId'], 'left'),
            'assessment.0.key.correctOptionId invalidAssessmentKey',
        ],
        [
            '초깃값 계산 실패',
            change(['variables', 0, 'initial'], 3, change(['components', 3], failingNode)),
            'components.3 derivationFailed',
        ],
    ])('LEARN-ENGINE-12 실행할 수 없는 수업을 거부한다: %s', (_name, input, expected) => {
        expect(problems(validateLesson(registry, input))).toEqual([expected]);
    });

    const nested = (depth: number): unknown =>
        JSON.parse(`${'['.repeat(depth)}${']'.repeat(depth)}`);
    const cyclic: Record<string, unknown> = {};
    cyclic['self'] = cyclic;

    it.each([
        ['깊은 속성', change(['components', 0, 'props', 'memo'], nested(5000))],
        ['깊은 정답', change(['assessment', 0, 'key'], nested(5000))],
        ['순환 속성', change(['components', 0, 'props', 'memo'], cyclic)],
    ])('LEARN-ENGINE-12 처리할 수 없는 구조를 예외 없이 거부한다: %s', (_name, input) => {
        for (const result of [
            validateLesson(registry, input),
            openLearnerLesson(registry, input),
        ]) {
            expect(problems(result)).toEqual([expect.stringMatching(/ malformed$/u)]);
        }
    });

    it.each([
        ['65자 ID', change(['id'], 'a'.repeat(65)), 'id malformed'],
        ['빈 힌트', change(['assessment', 0, 'hints'], ['']), 'assessment.0.hints.0 malformed'],
        [
            '무한대',
            change(['variables', 0, 'max'], Number.POSITIVE_INFINITY),
            'variables.0.max malformed',
        ],
        [
            '중첩된 __proto__',
            change(['components', 0, 'props'], JSON.parse('{"__proto__":{"secret":1}}')),
            'components.0.props.__proto__ malformed',
        ],
    ])('LEARN-ENGINE-12 입력 규칙을 어긴 값의 위치를 알린다: %s', (_name, input, expected) => {
        expect(problems(validateLesson(registry, input))).toEqual([expected]);
    });

    it('LEARN-ENGINE-12 64자 ID를 허용한다', () => {
        expect(validateLesson(registry, change(['id'], 'a'.repeat(64))).ok).toBe(true);
    });

    it.each([
        [
            '컴포넌트 ID',
            change(
                ['components'],
                [{ ...slider, id: 'q1', bindings: { value: 'base' } }, ...components()]
            ),
            'components.3.id duplicateId',
        ],
        [
            '변수 ID',
            change(['variables', 1], { ...base, initial: 0, min: 0, max: 1 }),
            'variables.1.id duplicateId',
        ],
        [
            '평가 정보',
            change(['assessment'], [item('q1'), item('q1')]),
            'assessment.1.componentId duplicateId,assessment.0.key.correctOptionId invalidAssessmentKey',
        ],
    ])('LEARN-ENGINE-13 중복에서 생긴 문제를 다시 알리지 않는다: %s', (_name, input, expected) => {
        expect(problems(validateLesson(registry, input)).join(',')).toBe(expected);
    });

    it('LEARN-ENGINE-12 이유를 사람이 읽을 수 있게 알린다', () => {
        const result = validateLesson(registry, change(['title'], ''));
        expect(result.ok ? [] : result.error.map(({ message }) => message)).toEqual([
            expect.stringMatching(/[가-힣]/),
        ]);
    });

    it('LEARN-ENGINE-13 서로 다른 문제를 한 번에 모두 알린다', () => {
        const input = change(
            ['assessment', 0, 'key', 'correctOptionId'],
            'left',
            change(['components', 0, 'type'], 'math.unknown')
        );
        expect(problems(validateLesson(registry, input))).toEqual([
            'components.0.type unknownComponentType',
            'assessment.0.key.correctOptionId invalidAssessmentKey',
        ]);
    });

    it('LEARN-ENGINE-02 검증한 뒤 입력을 바꿔도 수업은 그대로다', () => {
        const input = exampleLesson();
        const lesson = valid(input);
        change(['variables', 0, 'initial'], 3, input);
        change(['components', 0, 'props', 'probes', 0], 7, input);
        expect(lesson.definition).toEqual(exampleLesson());
        expect(Object.isFrozen(lesson.definition.components[0]?.props['probes'])).toBe(true);
    });
});

describe('학생용 수업', () => {
    it('LEARN-ENGINE-14 평가 정보 없이 전송하고 다시 실행한다', () => {
        const lesson = valid();
        const json = JSON.stringify(lesson.toLearner().definition);
        for (const secret of ['assessment', 'correctOptionId', 'hints', '비교해', 'explanation']) {
            expect(json).not.toContain(secret);
        }
        for (const secret of ['양의 지수', 'tutorPolicy', 'socratic']) {
            expect(json).not.toContain(secret);
        }
        expect(reopen(lesson).snapshot()).toEqual(start(lesson).snapshot());
    });

    it('LEARN-ENGINE-15 평가 정보가 든 원본을 학생용으로 열지 않는다', () => {
        expect(problems(openLearnerLesson(registry, exampleLesson()))).toContain(
            'assessment malformed'
        );
    });

    it('LEARN-ENGINE-15 일부만 남은 평가 정보도 거부한다', () => {
        const input = change(['tutorPolicy']);
        expect(problems(openLearnerLesson(registry, input))).toEqual(['assessment malformed']);
    });
});

describe('채점', () => {
    it.each([
        ['up', 'correct'],
        ['down', 'incorrect'],
    ])('LEARN-ENGINE-16 답을 판정한다: %s', (optionId, verdict) => {
        expect(gradeAnswer(valid(), 'q1', { optionId })).toEqual({ ok: true, value: { verdict } });
    });

    it.each([
        ['없는 선택지', 'q1', { optionId: 'left' }, 'invalidAnswer'],
        ['null', 'q1', null, 'invalidAnswer'],
        ['문제가 아닌 컴포넌트', 'plot', { optionId: 'up' }, 'unknownQuestion'],
        ['없는 컴포넌트', 'q9', { optionId: 'up' }, 'unknownQuestion'],
    ])('LEARN-ENGINE-16 채점할 수 없는 요청을 거부한다: %s', (_name, id, answer, code) => {
        expect(gradeAnswer(valid(), id, answer)).toMatchObject({ ok: false, error: { code } });
    });
});

describe('플러그인 조합', () => {
    it('LEARN-ENGINE-18 수학 플러그인이 없으면 그래프만 거부하고 기본 활동은 실행한다', () => {
        const basic = createRegistry([basicPlugin]);
        expect(problems(validateLesson(basic, exampleLesson()))).toEqual([
            'components.0.type unknownComponentType',
        ]);
        const runtime = start(valid(change(['components'], components().slice(1)), basic));
        runtime.dispatch({ type: 'setVariable', variableId: 'base', value: 3 });
        expect(runtime.snapshot()).toMatchObject({ variables: { base: 3 }, observations: {} });
    });
});

function components(): unknown[] {
    return Reflect.get(exampleLesson(), 'components') as unknown[];
}
