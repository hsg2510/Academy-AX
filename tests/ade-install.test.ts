import { execFileSync } from 'node:child_process';
import { homedir } from 'node:os';
import path from 'node:path';
import { readFileSync, realpathSync } from 'node:fs';
import { expect, test } from 'vitest';

const cli = '.ade/ade.mjs';
const read = (path: string) => readFileSync(path, 'utf8');
const version = '1.2.0';

test.skipIf(process.cwd() === '/work/repo')(
    'AX-PROVIDER-01 runs the pinned internal npm release through the project launcher',
    () => {
        expect(JSON.parse(read('.ade/config.json'))).toMatchObject({
            ade: {
                version,
                registry: 'https://artifactory.navercorp.com/artifactory/api/npm/npm-naver/',
                sha256: '1b1d0aebdd8a71527dc774f5dec55a54589a48176b32c6013c1398e57a147363',
                integrity:
                    'sha512-It9x9A/qsEj6VWTlaMsH8YGIhkcJHNc4if/iJCBrdFwTovLRW7OijkUjCsGP1Ufcc1Avn0G/y1Y4P1ZFogs5/g==',
            },
        });
        expect(JSON.parse(read('.ade/ade.lock.json'))).toMatchObject({
            version,
            packages: { '': { version } },
        });
        expect(
            execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim()
        ).toBe(version);
        expect(JSON.parse(read('package.json'))).toMatchObject({ scripts: { ade: 'node ' + cli } });
    }
);

test.skipIf(process.cwd() === '/work/repo')(
    'AX-PROVIDER-02 both agents use the pinned common skill and the Academy-AX finish step',
    () => {
        const skill = '.agents/skills/ade-develop';
        const home = process.env['ADE_HOME'] ?? path.join(homedir(), '.ade');
        const workflow = path.join(home, 'runtime', version, 'cli', 'workflow');
        expect(realpathSync('.claude/skills/ade-develop')).toBe(realpathSync(skill));
        for (const name of [
            'SKILL.md',
            'assets/design-template.md',
            'assets/develop-template.md',
            'assets/spec-template.md',
            'references/gof.md',
            'references/example-map.md',
            'references/spec-format.md',
            'references/quality-review.md',
            'references/qa.md',
            'references/qa-agent.md',
            'references/browser-qa.md',
        ]) {
            expect(read(path.join(skill, name))).toBe(read(path.join(workflow, name)));
        }
        expect(read('.ade/develop.md')).toContain('python3 -B scripts/code-map/finish.py');
    }
);
