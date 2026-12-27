import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { expect, test } from 'vitest';

const source = '.ade/tools/source';
const cli = source + '/apps/cli/dist/index.js';
const read = (path: string) => readFileSync(path, 'utf8');

test.skipIf(process.cwd() === '/work/repo')(
    'AX-PROVIDER-01 runs the pinned unmodified ADE 0.5.0 CLI',
    () => {
        const git = (...args: string[]) =>
            execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' }).trim();
        expect(git('rev-parse', 'HEAD')).toBe('5ba1cdf1a7a6111094401dbb98a299d9e99e9c2d');
        expect(git('status', '--porcelain')).toBe('');
        expect(
            execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim()
        ).toBe('0.5.0');
        expect(JSON.parse(read('package.json'))).toMatchObject({ scripts: { ade: 'node ' + cli } });
    }
);

test.skipIf(process.cwd() === '/work/repo')(
    'AX-PROVIDER-02 both agents use the portable resources with the Academy-AX finish step',
    () => {
        const skill = '.agents/skills/ade-develop';
        expect(realpathSync('.claude/skills/ade-develop')).toBe(realpathSync(skill));
        for (const name of [
            'assets/design-template.md',
            'assets/spec-template.md',
            'references/gof.md',
            'references/example-map.md',
            'references/spec-format.md',
            'references/quality-review.md',
            'references/qa.md',
        ]) {
            expect(read(skill + '/' + name)).toBe(read(source + '/apps/cli/dist/workflow/' + name));
        }
        expect(read(skill + '/SKILL.md')).toContain('python3 -B scripts/code-map/finish.py');
    }
);
