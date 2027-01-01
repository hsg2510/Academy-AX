import process from 'node:process';
import path from 'node:path';
import ts from 'typescript';

export function findCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
    const cycles: string[][] = [];
    const done = new Set<string>();
    const stack: string[] = [];
    function visit(file: string): void {
        const index = stack.indexOf(file);
        if (index !== -1) {
            cycles.push([...stack.slice(index), file]);
            return;
        }
        if (done.has(file)) return;
        stack.push(file);
        for (const target of graph.get(file) ?? []) visit(target);
        stack.pop();
        done.add(file);
    }
    for (const file of graph.keys()) visit(file);
    return cycles;
}

function compilerOptions(file: string, cache: Map<string, ts.CompilerOptions>): ts.CompilerOptions {
    const config = ts.findConfigFile(path.dirname(file), (candidate) =>
        ts.sys.fileExists(candidate)
    );
    if (config === undefined) throw new Error('tsconfig 없음: ' + file);
    const cached = cache.get(config);
    if (cached !== undefined) return cached;
    const parsed = ts.getParsedCommandLineOfConfigFile(
        config,
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic(diagnostic) {
                throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '));
            },
        }
    );
    if (!parsed || parsed.errors.length > 0) throw new Error('tsconfig 확인: ' + config);
    cache.set(config, parsed.options);
    return parsed.options;
}

/** 타입 전용 import와 re-export도 참조에 포함한다. */
export function dependencies(files: ReadonlyMap<string, string>): Map<string, string[]> {
    const graph = new Map<string, string[]>();
    const cache = new Map<string, ts.CompilerOptions>();
    for (const [file, text] of files) {
        const source = path.resolve(file);
        const options = compilerOptions(source, cache);
        const targets: string[] = [];
        for (const node of ts.createSourceFile(source, text, ts.ScriptTarget.Latest).statements) {
            if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
            const name = node.moduleSpecifier;
            if (!name || !ts.isStringLiteral(name)) continue;
            const target = ts.resolveModuleName(name.text, source, options, ts.sys).resolvedModule;
            if (!target) continue;
            const relative = path.relative(process.cwd(), target.resolvedFileName);
            if (files.has(relative)) targets.push(relative);
        }
        graph.set(file, targets);
    }
    return graph;
}
