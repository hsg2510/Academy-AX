import type { ZodType } from 'zod';
import { inspectAssessment } from './assessment.js';
import { inspectComponent } from './component-check.js';
import type { InspectedComponent } from './component-check.js';
import type { Result } from './component.js';
import { deepFreeze } from './freeze.js';
import { findDuplicates, relocate } from './issue.js';
import { createAuthorLesson, createLearnerLesson } from './lesson.js';
import type {
    AuthorLesson,
    LearnerLesson,
    LearnerLessonDefinition,
    LessonComponent,
    LessonIssue,
    NumberVariable,
} from './lesson.js';
import { parse } from './parse.js';
import type { ComponentRegistry } from './registry.js';
import {
    SCHEMA_VERSION,
    authorLessonSchema,
    learnerLessonSchema,
    versionedSchema,
} from './schema.js';
import { observeComponent } from './observe.js';
import { normalizeVariable } from './variable.js';

/**
 * 저장소나 모델에서 받은 수업 원본을 검증한다. 정답까지 검사하므로 서버에서 사용한다.
 *
 * @param registry 수업에서 사용할 수 있는 컴포넌트 목록
 * @param input 아직 신뢰할 수 없는 수업 데이터
 * @returns 검증한 제작자용 수업 또는 발견한 문제 목록
 */
export function validateLesson(
    registry: ComponentRegistry,
    input: unknown
): Result<AuthorLesson, readonly LessonIssue[]> {
    const definition = parseDefinition(authorLessonSchema, input);
    if (!definition.ok) return definition;

    const { components, issues } = inspectContent(registry, definition.value);
    const assessment = inspectAssessment(definition.value.assessment, components);
    const found = [...issues, ...assessment.issues];
    if (found.length > 0) return { ok: false, error: found };
    return {
        ok: true,
        value: createAuthorLesson(
            finalize(definition.value),
            executable(components),
            assessment.graders
        ),
    };
}

/**
 * 서버에서 받은 학생용 수업을 검증한다. 학생 브라우저에서 사용한다.
 * 평가 정보가 들어 있으면 정답이 노출된 것이므로 거부한다.
 *
 * @param registry 학생 앱에 등록한 컴포넌트 목록
 * @param input 아직 신뢰할 수 없는 학생용 수업 데이터
 * @returns 실행할 수 있는 학생용 수업 또는 발견한 문제 목록
 */
export function openLearnerLesson(
    registry: ComponentRegistry,
    input: unknown
): Result<LearnerLesson, readonly LessonIssue[]> {
    const definition = parseDefinition(learnerLessonSchema, input);
    if (!definition.ok) return definition;

    const { components, issues } = inspectContent(registry, definition.value);
    if (issues.length > 0) return { ok: false, error: issues };
    return {
        ok: true,
        value: createLearnerLesson(finalize(definition.value), executable(components)),
    };
}

function parseDefinition<T>(schema: ZodType<T>, input: unknown): Result<T, readonly LessonIssue[]> {
    const versioned = versionedSchema.safeParse(input);
    if (versioned.success && versioned.data.schemaVersion !== SCHEMA_VERSION) {
        const message = `지원하는 수업 형식 버전은 ${String(SCHEMA_VERSION)}입니다.`;
        const path = ['schemaVersion'];
        return { ok: false, error: [{ code: 'unsupportedSchemaVersion', path, message }] };
    }
    const parsed = parse(schema, input);
    return parsed.ok
        ? { ok: true, value: parsed.value }
        : { ok: false, error: relocate(parsed.error, 'malformed') };
}

interface InspectedContent {
    readonly components: readonly InspectedComponent[];
    readonly issues: readonly LessonIssue[];
}

function inspectContent(
    registry: ComponentRegistry,
    { variables, components: nodes }: LearnerLessonDefinition
): InspectedContent {
    const components = nodes.map((node, index) =>
        inspectComponent(registry, variables, node, index)
    );
    const duplicateNodes = findDuplicates(
        nodes.map(({ id }) => id),
        (index) => ['components', index, 'id']
    );
    const variableIssues = [
        ...findDuplicates(
            variables.map(({ id }) => id),
            (index) => ['variables', index, 'id']
        ),
        ...variables.flatMap((variable, index) => inspectVariable(variable, index)),
    ];
    const issues = [
        ...duplicateNodes,
        ...components.flatMap((component) => component.issues),
        ...variableIssues,
    ];
    // 변수가 잘못되면 계산도 믿을 수 없으므로 원인이 되는 문제만 알린다.
    return variableIssues.length > 0
        ? { components, issues }
        : { components, issues: [...issues, ...inspectInitialValues(components, variables)] };
}

function inspectVariable(variable: NumberVariable, index: number): LessonIssue[] {
    const path = ['variables', index];
    const { id, min, max, step } = variable;
    if (min >= max || step <= 0) {
        const message = `변수 ${id}의 최솟값은 최댓값보다 작고 간격은 0보다 커야 합니다.`;
        return [{ code: 'invalidVariable', path, message }];
    }
    return (['initial', 'max'] as const).flatMap((field): LessonIssue[] => {
        if (normalizeVariable(variable, variable[field]).ok) return [];
        const message = `변수 ${id}의 ${field} 값이 범위나 간격에 맞지 않습니다.`;
        return [{ code: 'invalidVariable', path: [...path, field], message }];
    });
}

function inspectInitialValues(
    components: readonly InspectedComponent[],
    variables: readonly NumberVariable[]
): LessonIssue[] {
    const initial = new Map(
        variables.map((variable) => [variable.id, normalize(variable, variable.initial)])
    );
    return components.flatMap(({ node, resolved, issues }, index): LessonIssue[] => {
        if (!resolved || issues.length > 0) return [];
        const observed = observeComponent({ node, resolved }, initial);
        if (observed === undefined || observed.ok) return [];
        const message = `${node.id}의 초깃값을 계산하지 못했습니다: ${observed.error.message}`;
        return [{ code: 'derivationFailed', path: ['components', index], message }];
    });
}

/** 검증을 마친 정의에서 변수의 계산 오차를 없애고 변경할 수 없게 만든다. */
function finalize<T extends LearnerLessonDefinition>(definition: T): T {
    const variables = definition.variables.map((variable) => ({
        ...variable,
        initial: normalize(variable, variable.initial),
        max: normalize(variable, variable.max),
    }));
    return deepFreeze({ ...definition, variables });
}

/** 이미 검증한 값에 사용하므로 거부되지 않는다. */
function normalize(variable: NumberVariable, value: number): number {
    const normalized = normalizeVariable(variable, value);
    return normalized.ok ? normalized.value : value;
}

function executable(components: readonly InspectedComponent[]): readonly LessonComponent[] {
    return Object.freeze(
        components.flatMap(({ node, resolved }) => (resolved ? [{ node, resolved }] : []))
    );
}
