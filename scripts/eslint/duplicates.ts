import ts from 'typescript';

const WINDOW = 60;
type Locations = Map<string, string[]>;

/** 구문 트리의 말단 토큰을 비교하므로 주석과 서식은 제외하고 문자열과 식별자는 보존한다. */
function tokens(file: string, text: string): { name: string; line: number }[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
    const result: { name: string; line: number }[] = [];
    function walk(node: ts.Node): void {
        if (ts.isJSDoc(node)) return;
        if (node.kind <= ts.SyntaxKind.LastToken) {
            if (node.kind !== ts.SyntaxKind.EndOfFileToken) {
                const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
                result.push({ name: node.getText(source), line: line + 1 });
            }
            return;
        }
        for (const child of node.getChildren(source)) walk(child);
    }
    walk(source);
    return result;
}

export function duplicates(files: ReadonlyMap<string, string>): Locations {
    const windows: Locations = new Map();
    for (const [file, text] of files) {
        const items = tokens(file, text);
        const previous = new Map<string, number>();
        for (let i = 0; i <= items.length - WINDOW; i++) {
            const key = JSON.stringify(items.slice(i, i + WINDOW).map((item) => item.name));
            if ((previous.get(key) ?? -WINDOW) + WINDOW > i) continue;
            previous.set(key, i);
            const locations = windows.get(key) ?? [];
            locations.push(file + ':' + String(items[i]?.line));
            windows.set(key, locations);
        }
    }
    for (const [key, hits] of windows) if (hits.length < 2) windows.delete(key);
    return windows;
}

function increase(before: Locations, after: Locations): number {
    let count = 0;
    for (const [key, hits] of after) {
        count += Math.max(0, hits.length - (before.get(key)?.length ?? 1));
    }
    return count;
}

export function changes(before: Locations, after: Locations): { added: number; removed: number } {
    return { added: increase(before, after), removed: increase(after, before) };
}
