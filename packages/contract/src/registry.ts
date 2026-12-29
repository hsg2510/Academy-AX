import type { ComponentDefinition } from './component.js';

/** 현재 엔진이 지원하는 플러그인 계약의 버전. 플러그인과 엔진의 약속이 바뀌면 올린다. */
export const CONTRACT_VERSION = 1;

/** 함께 배포하는 컴포넌트 묶음. 기본 플러그인과 수학 플러그인이 각각 하나다. */
export interface LearningPlugin {
    /** 플러그인을 구분하는 이름. 한 레지스트리에 같은 ID를 두 번 등록할 수 없다. */
    readonly id: string;
    /** 플러그인이 따르는 계약 버전. `CONTRACT_VERSION`과 다르면 등록을 거부한다. */
    readonly contractVersion: number;
    /** 플러그인이 제공하는 컴포넌트 정의 */
    readonly components: readonly ComponentDefinition[];
}

/**
 * 컴포넌트를 찾은 결과. 종류를 모르는 경우와 버전만 맞지 않는 경우를 구분해
 * 플러그인이 빠졌는지, 버전을 바꿔야 하는지 알 수 있다.
 */
export type ComponentLookup =
    /** 타입과 버전이 모두 일치한다. */
    | { readonly status: 'found'; readonly definition: ComponentDefinition }
    /** 등록되지 않은 타입이다. */
    | { readonly status: 'unknownType' }
    /** 타입은 있지만 요청한 버전이 없다. `supported`는 등록된 버전 목록이다. */
    | { readonly status: 'unsupportedVersion'; readonly supported: readonly number[] };

/** 등록한 컴포넌트를 조회하는 목록. 만든 뒤에는 바꿀 수 없다. */
export interface ComponentRegistry {
    /** 타입과 버전으로 컴포넌트를 찾는다. */
    lookup(type: string, version: number): ComponentLookup;
    /** 등록한 모든 컴포넌트를 반환한다. */
    list(): readonly ComponentDefinition[];
}

/** 플러그인을 등록할 때 발견한 충돌 하나. */
export interface RegistrationIssue {
    /**
     * 충돌 종류
     * - `duplicatePlugin` 같은 플러그인 ID가 이미 있다.
     * - `duplicateComponent` 타입과 버전이 같은 컴포넌트가 이미 있다.
     * - `unsupportedContractVersion` 지원하지 않는 계약 버전이다.
     */
    readonly code: 'duplicatePlugin' | 'duplicateComponent' | 'unsupportedContractVersion';
    /** 문제가 발생한 플러그인의 ID */
    readonly pluginId: string;
    /** 개발자가 읽을 수 있는 문제 설명 */
    readonly message: string;
}

/** 플러그인 등록에 실패했을 때 던지는 예외. 앱을 조립하는 코드의 오류이므로 시작을 중단한다. */
export class PluginRegistrationError extends Error {
    override readonly name = 'PluginRegistrationError';
    /** 발견한 모든 충돌 */
    readonly issues: readonly RegistrationIssue[];

    /** @param issues 등록하면서 발견한 충돌 목록 */
    constructor(issues: readonly RegistrationIssue[]) {
        super(issues.map(({ message }) => message).join('\n'));
        this.issues = issues;
    }
}

/**
 * 플러그인 목록을 검사해 레지스트리를 만든다.
 *
 * @param plugins 앱이 사용할 플러그인 전체. 나중에 추가할 수 없다.
 * @throws PluginRegistrationError 충돌이 하나라도 있을 때
 */
export function createRegistry(plugins: readonly LearningPlugin[]): ComponentRegistry {
    const issues = [...findPluginIssues(plugins), ...findComponentIssues(plugins)];
    if (issues.length > 0) throw new PluginRegistrationError(issues);

    const definitions = Object.freeze(plugins.flatMap(({ components }) => components));
    return Object.freeze({
        list: () => definitions,
        lookup: (type: string, version: number): ComponentLookup => {
            const candidates = definitions.filter((definition) => definition.type === type);
            const definition = candidates.find((candidate) => candidate.version === version);
            if (definition) return { status: 'found', definition };
            if (candidates.length === 0) return { status: 'unknownType' };
            return {
                status: 'unsupportedVersion',
                supported: candidates.map((candidate) => candidate.version),
            };
        },
    });
}

function findPluginIssues(plugins: readonly LearningPlugin[]): RegistrationIssue[] {
    const ids = new Set<string>();
    return plugins.flatMap(({ id: pluginId, contractVersion }) => {
        const issues: RegistrationIssue[] = [];
        if (ids.has(pluginId)) {
            const message = `플러그인 ${pluginId}이(가) 중복됩니다.`;
            issues.push({ code: 'duplicatePlugin', pluginId, message });
        }
        ids.add(pluginId);
        if (contractVersion !== CONTRACT_VERSION) {
            const message = `플러그인 ${pluginId}의 계약 버전 ${String(contractVersion)}을(를) 지원하지 않습니다.`;
            issues.push({ code: 'unsupportedContractVersion', pluginId, message });
        }
        return issues;
    });
}

function findComponentIssues(plugins: readonly LearningPlugin[]): RegistrationIssue[] {
    const keys = new Set<string>();
    return plugins.flatMap(({ id: pluginId, components }) =>
        components.flatMap(({ type, version }): RegistrationIssue[] => {
            const key = `${type}@${String(version)}`;
            const duplicated = keys.has(key);
            keys.add(key);
            const message = `플러그인 ${pluginId}의 컴포넌트 ${key}이(가) 중복됩니다.`;
            return duplicated ? [{ code: 'duplicateComponent', pluginId, message }] : [];
        })
    );
}
