import type { ComponentDefinition, ResolvedComponent } from './component.js';
import { relocate } from './issue.js';
import type { ComponentNode, LessonIssue, NumberVariable } from './lesson.js';
import type { ComponentRegistry } from './registry.js';

export interface InspectedComponent {
    readonly node: ComponentNode;
    /** 타입이나 속성에 문제가 있으면 없다. */
    readonly resolved?: ResolvedComponent;
    readonly issues: readonly LessonIssue[];
}

/** 컴포넌트를 레지스트리에서 찾아 속성과 변수 연결을 검사한다. */
export function inspectComponent(
    registry: ComponentRegistry,
    variables: readonly NumberVariable[],
    node: ComponentNode,
    index: number
): InspectedComponent {
    const path = ['components', index] as const;
    const found = findDefinition(registry, node, path);
    if ('code' in found) return { node, issues: [found] };

    const resolved = found.resolve(node.props);
    // 속성이 틀리면 이름이 고정된 컴포넌트만 연결할 자리를 알 수 있다.
    const names = resolved.ok ? resolved.value.bindings : found.bindings;
    const issues = inspectBindings(names, variables, node, path);
    return resolved.ok
        ? { node, resolved: resolved.value, issues }
        : {
              node,
              issues: [...relocate(resolved.error, 'invalidProps', [...path, 'props']), ...issues],
          };
}

function findDefinition(
    registry: ComponentRegistry,
    { type, version }: ComponentNode,
    path: LessonIssue['path']
): ComponentDefinition | LessonIssue {
    const result = registry.lookup(type, version);
    switch (result.status) {
        case 'found': {
            return result.definition;
        }
        case 'unknownType': {
            const message = `등록되지 않은 컴포넌트입니다: ${type}`;
            return { code: 'unknownComponentType', path: [...path, 'type'], message };
        }
        case 'unsupportedVersion': {
            const message = `${type}의 지원 버전은 ${result.supported.join(', ')}입니다.`;
            return { code: 'unsupportedComponentVersion', path: [...path, 'version'], message };
        }
    }
}

function inspectBindings(
    names: readonly string[] | undefined,
    variables: readonly NumberVariable[],
    { bindings }: ComponentNode,
    path: LessonIssue['path']
): LessonIssue[] {
    const missing = (names ?? [])
        .filter((name) => !Object.hasOwn(bindings, name))
        .map((name) => ({
            code: 'missingBinding' as const,
            path: [...path, 'bindings', name],
            message: `${name}에 연결할 변수가 필요합니다.`,
        }));
    const invalid = Object.entries(bindings).flatMap(([name, variableId]): LessonIssue[] => {
        const bindingPath = [...path, 'bindings', name];
        if (names && !names.includes(name)) {
            const message = `${name}은(는) 이 컴포넌트에서 연결할 수 없습니다.`;
            return [{ code: 'unknownBinding', path: bindingPath, message }];
        }
        if (variables.some(({ id }) => id === variableId)) return [];
        const message = `수업에 변수 ${variableId}이(가) 없습니다.`;
        return [{ code: 'unknownVariable', path: bindingPath, message }];
    });
    return [...missing, ...invalid];
}
