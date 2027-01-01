import { execFileSync } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import { ESLint } from 'eslint';
import { changes, duplicates } from './duplicates.js';
import { sources } from './products.js';

const ref = process.argv[2] ?? 'HEAD';
const revision = execFileSync(
    'git',
    ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'],
    { encoding: 'utf8' }
).trim();
const files = sources();
const rules = new Set(['complexity', 'max-depth', 'max-statements']);
const lint = new ESLint();
const results = await lint.lintFiles([...files.keys()]);
const warnings = results.flatMap(({ filePath, messages }) =>
    messages
        .filter(({ ruleId }) => ruleId !== null && rules.has(ruleId))
        .map(({ ruleId, line, message }) => ({
            file: path.relative(process.cwd(), filePath),
            line,
            ruleId,
            message,
        }))
);
if (results.some((result) => result.fatalErrorCount > 0)) throw new Error('ESLint 분석 실패');
const before = duplicates(sources(revision));
const current = duplicates(files);
const examples = [...current]
    .filter(([key, hits]) => hits.length > (before.get(key)?.length ?? 1))
    .slice(0, 10)
    .map(([, hits]) => hits);
console.log(
    JSON.stringify(
        {
            revision,
            files: files.size,
            warnings,
            duplicateWindows: {
                ...changes(before, current),
                distinct: current.size,
                examples,
                locations: [...current.values()],
            },
        },
        null,
        2
    )
);

if (warnings.length > 0 || current.size > 0) process.exitCode = 1;
