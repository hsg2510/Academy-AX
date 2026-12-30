import { parse, validateLesson } from '@learning/contract';
import type {
    AuthorLesson,
    AuthorLessonDefinition,
    ComponentRegistry,
    PropertyIssue,
    Result,
} from '@learning/contract';
import type { ZodType } from 'zod';
import { applyCommands } from './apply.js';
import { MAX_COMMANDS, createGeneration, editGeneration } from './commands.js';
import type { EditCommand } from './commands.js';
import { compareLessons } from './compare.js';
import { inspectRanges } from './range.js';
import type {
    Authoring,
    AuthoringOptions,
    CreateRequest,
    EditOutcome,
    EditRejection,
    EditRejectionCode,
    EditRequest,
    GenerationLimits,
} from './types.js';

/** 요청 문장의 최대 길이. 앞뒤 공백은 세지 않는다. */
export const MAX_REQUEST_LENGTH = 500;
const LIMITS: GenerationLimits = { commands: MAX_COMMANDS, components: 30, variables: 10 };

interface Rejected {
    readonly ok: false;
    readonly error: EditRejection;
}

/** 생성기의 응답을 검사해 제안으로 바꾸는 창구를 만든다. */
export function createAuthoring(options: AuthoringOptions): Authoring {
    return Object.freeze({
        propose: (request: EditRequest) => propose(options, request),
        create: (request: CreateRequest) => create(options, request),
    });
}

type Outcome = Result<EditOutcome, EditRejection>;

async function propose(options: AuthoringOptions, { text, lesson }: EditRequest): Promise<Outcome> {
    const answer = await ask(options, editGeneration, text, lesson.definition);
    if (!answer.ok) return answer;
    if (answer.value.kind === 'question') return { ok: true, value: answer.value };
    return toProposal(editLesson(options.components, lesson, answer.value.commands));
}

async function create(
    options: AuthoringOptions,
    { text, lessonId }: CreateRequest
): Promise<Outcome> {
    const answer = await ask(options, createGeneration, text, null);
    if (!answer.ok) return answer;
    if (answer.value.kind === 'question') return { ok: true, value: answer.value };
    const definition: AuthorLessonDefinition = {
        schemaVersion: 2,
        id: lessonId,
        ...answer.value.lesson,
        tutorPolicy: { strategy: 'socratic', allowDirectAnswer: false },
    };
    return toProposal(inspectLesson(options.components, definition));
}

/** 요청 문장을 검사해 생성기에 보내고, 정해진 형식의 응답만 받는다. */
async function ask<T>(
    { components, generation, onError }: AuthoringOptions,
    schema: ZodType<T>,
    raw: string,
    lesson: AuthorLessonDefinition | null
): Promise<Result<T, EditRejection>> {
    const text = raw.trim();
    if (text.length === 0 || text.length > MAX_REQUEST_LENGTH) {
        const message = `요청은 1자–${String(MAX_REQUEST_LENGTH)}자로 적어 주세요.`;
        return reject('invalidRequest', [{ path: ['text'], message }]);
    }

    let response: unknown;
    try {
        response = await generation.generate({
            text,
            lesson,
            components: components.list().map((definition) => definition.describe()),
            limits: LIMITS,
        });
    } catch (error) {
        onError(error);
        const message = '제안을 만드는 서비스가 응답하지 않았습니다.';
        return reject('generationFailed', [{ path: [], message }]);
    }
    const parsed = parse(schema, response);
    return parsed.ok ? parsed : reject('malformedResponse', parsed.error);
}

function toProposal(inspected: Result<AuthorLesson, EditRejection>): Outcome {
    return inspected.ok
        ? { ok: true, value: { kind: 'proposal', lesson: inspected.value } }
        : inspected;
}

function editLesson(
    registry: ComponentRegistry,
    { definition }: AuthorLesson,
    commands: readonly EditCommand[]
): Result<AuthorLesson, EditRejection> {
    const applied = applyCommands(definition, commands);
    if (!applied.ok) return reject('commandFailed', applied.error);
    const inspected = inspectLesson(registry, applied.value);
    if (!inspected.ok) return inspected;

    if (compareLessons(definition, inspected.value.definition).changes.length === 0) {
        const message = '요청을 적용해도 수업에서 달라지는 내용이 없습니다.';
        return reject('noChange', [{ path: [], message }]);
    }
    return inspected;
}

/** 부분 수정과 새 수업이 함께 쓰는 검사. 개수 한도, 수업 검증, 범위 끝 계산의 순서로 확인한다. */
function inspectLesson(
    registry: ComponentRegistry,
    definition: AuthorLessonDefinition
): Result<AuthorLesson, EditRejection> {
    const excess = inspectSize(definition);
    if (excess.length > 0) return reject('limitExceeded', excess);
    const validated = validateLesson(registry, definition);
    if (!validated.ok) return reject('invalidLesson', validated.error);
    const failures = inspectRanges(validated.value);
    return failures.length > 0 ? reject('invalidLesson', failures) : validated;
}

function inspectSize({ components, variables }: AuthorLessonDefinition): PropertyIssue[] {
    return (
        [
            ['components', '컴포넌트', components.length],
            ['variables', '변수', variables.length],
        ] as const
    )
        .filter(([key, , count]) => count > LIMITS[key])
        .map(([key, name, count]) => ({
            path: [key],
            message: `${name}은(는) ${String(LIMITS[key])}개까지 넣을 수 있습니다. 지금은 ${String(count)}개입니다.`,
        }));
}

function reject(code: EditRejectionCode, issues: readonly PropertyIssue[]): Rejected {
    return { ok: false, error: { code, issues } };
}
