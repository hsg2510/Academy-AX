import { parse, validateLesson } from '@learning/contract';
import type {
    AuthorLesson,
    AuthorLessonDefinition,
    ComponentRegistry,
    PropertyIssue,
    Result,
} from '@learning/contract';
import { applyCommands } from './apply.js';
import { MAX_COMMANDS, generation } from './commands.js';
import type { EditCommand } from './commands.js';
import { compareLessons } from './compare.js';
import { inspectRanges } from './range.js';
import type {
    Authoring,
    AuthoringOptions,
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
    return Object.freeze({ propose: (request: EditRequest) => propose(options, request) });
}

async function propose(
    { components, generation: port, onError }: AuthoringOptions,
    { text: raw, lesson }: EditRequest
): Promise<Result<EditOutcome, EditRejection>> {
    const text = raw.trim();
    if (text.length === 0 || text.length > MAX_REQUEST_LENGTH) {
        const message = `요청은 1자–${String(MAX_REQUEST_LENGTH)}자로 적어 주세요.`;
        return reject('invalidRequest', [{ path: ['text'], message }]);
    }

    let response: unknown;
    try {
        response = await port.generate({
            text,
            lesson: lesson.definition,
            components: components.list().map((definition) => definition.describe()),
            limits: LIMITS,
        });
    } catch (error) {
        onError(error);
        const message = '제안을 만드는 서비스가 응답하지 않았습니다.';
        return reject('generationFailed', [{ path: [], message }]);
    }
    const parsed = parse(generation, response);
    if (!parsed.ok) return reject('malformedResponse', parsed.error);
    if (parsed.value.kind === 'question') return { ok: true, value: parsed.value };

    const edited = editLesson(components, lesson, parsed.value.commands);
    return edited.ok ? { ok: true, value: { kind: 'proposal', lesson: edited.value } } : edited;
}

function editLesson(
    registry: ComponentRegistry,
    { definition }: AuthorLesson,
    commands: readonly EditCommand[]
): Result<AuthorLesson, EditRejection> {
    const applied = applyCommands(definition, commands);
    if (!applied.ok) return reject('commandFailed', applied.error);
    const excess = inspectSize(applied.value);
    if (excess.length > 0) return reject('limitExceeded', excess);

    const validated = validateLesson(registry, applied.value);
    if (!validated.ok) return reject('invalidLesson', validated.error);
    const failures = inspectRanges(validated.value);
    if (failures.length > 0) return reject('invalidLesson', failures);

    if (compareLessons(definition, validated.value.definition).changes.length === 0) {
        const message = '요청을 적용해도 수업에서 달라지는 내용이 없습니다.';
        return reject('noChange', [{ path: [], message }]);
    }
    return validated;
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
