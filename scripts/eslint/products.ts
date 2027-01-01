import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** Git에서 제외된 빌드 결과와 테스트를 뺀 앱·패키지 구현. */
export function productFiles(revision?: string): string[] {
    const args =
        revision === undefined
            ? ['ls-files', '-z', '--cached', '--others', '--exclude-standard']
            : ['ls-tree', '-rz', '--name-only', revision];
    const paths = execFileSync('git', args, { encoding: 'utf8' }).split('\0');
    return paths.filter(
        (file) =>
            (revision !== undefined || existsSync(file)) &&
            /^(?:apps\/[^/]+\/|packages\/[^/]+\/src\/).+\.[cm]?tsx?$/u.test(file) &&
            !/(?:\/(?:tests|__tests__|testing|temp)\/|\.(?:spec|test|d)\.[cm]?tsx?$)/u.test(file)
    );
}

export function sources(revision?: string): Map<string, string> {
    const result = new Map<string, string>();
    for (const file of productFiles(revision)) {
        if (revision === undefined) {
            result.set(file, readFileSync(file, 'utf8'));
        } else {
            result.set(
                file,
                execFileSync('git', ['show', revision + ':' + file], { encoding: 'utf8' })
            );
        }
    }
    return result;
}
