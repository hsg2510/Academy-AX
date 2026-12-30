import type { ComponentView } from './view.js';

/** 등록한 화면을 조회하는 목록. 만든 뒤에는 바꿀 수 없다. */
export interface ViewRegistry {
    /** 타입과 버전이 모두 같은 화면을 찾는다. 없으면 undefined를 반환한다. */
    lookup(type: string, version: number): ComponentView | undefined;
}

/**
 * 화면 목록으로 레지스트리를 만든다.
 *
 * @param views 앱이 사용할 화면 전체. 나중에 추가할 수 없다.
 * @throws Error 타입과 버전이 같은 화면이 두 개 이상일 때. 앱을 조립하는 코드의 오류다.
 */
export function createViewRegistry(views: readonly ComponentView[]): ViewRegistry {
    const byKey = new Map<string, ComponentView>();
    for (const view of views) {
        const key = keyOf(view.type, view.version);
        if (byKey.has(key)) throw new Error(`화면 ${key}이(가) 중복됩니다.`);
        byKey.set(key, view);
    }
    return Object.freeze({
        lookup: (type: string, version: number) => byKey.get(keyOf(type, version)),
    });
}

function keyOf(type: string, version: number): string {
    return `${type}@${String(version)}`;
}
