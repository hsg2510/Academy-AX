import { execFileSync, spawnSync } from 'node:child_process';
import {
    chmodSync,
    copyFileSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = 'scripts/setup-worktree.sh';
/** 스크립트가 시스템에서 쓰는 도구. Node.js와 pnpm은 여기에 없다. */
const SYSTEM_TOOLS = ['bash', 'chmod', 'dirname', 'env', 'mktemp', 'rm', 'sed'];
const STEPS = ['pnpm install --frozen-lockfile', 'pnpm build:packages', 'pnpm setup:ade'];
const INNER = 'pnpm --filter ./packages/* run build';

let base: string;
let project: string;
let home: string;
let bin: string;

function program(file: string, body: string): void {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `#!/bin/sh\n${body}\n`);
    chmodSync(file, 0o755);
}
const system = (name: string) => {
    program(path.join(bin, 'uname'), `echo ${name}`);
};
const node = (folder: string, version: string) => {
    program(path.join(folder, 'node'), `echo v${version}`);
};
const nvmNode = (version: string, root = path.join(home, '.nvm')) => {
    node(path.join(root, 'versions/node', `v${version}`, 'bin'), version);
};

/** 단계마다 어느 pnpm이 어디서 어떤 Node.js로 무엇을 실행했는지 한 줄씩 남긴다. */
function pnpmBody(name: string, version = '10.33.0', fails = '-'): string {
    return `if [ "$*" = --version ]; then echo ${version}; exit; fi
echo "${name}|$PWD|$(node --version)|pnpm $*" >>"$SETUP_LOG"
if [ "pnpm $*" = "${fails}" ]; then exit 7; fi
if [ "$*" = build:packages ]; then pnpm --filter './packages/*' run build; fi`;
}
const pnpm = (folder: string, version?: string, fails?: string) => {
    program(path.join(folder, 'pnpm'), pnpmBody(path.relative(base, folder), version, fails));
};

function setup(more: Readonly<Record<string, string>> = {}) {
    const log = path.join(base, 'calls.log');
    writeFileSync(log, '');
    const ran = spawnSync('/bin/bash', [path.join(project, SCRIPT)], {
        cwd: base,
        env: { PATH: bin, HOME: home, TMPDIR: path.join(base, 'tmp'), SETUP_LOG: log, ...more },
        encoding: 'utf8',
    });
    const calls = readFileSync(log, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => line.split('|'));
    const column = (at: number) => calls.map((call) => call[at] ?? '');
    return {
        status: ran.status,
        stdout: ran.stdout,
        stderr: ran.stderr,
        commands: column(3),
        steps: column(3).filter((command) => command !== INNER),
        runners: [...new Set(column(0))],
        folders: [...new Set(column(1))],
        nodes: [...new Set(column(2))],
    };
}

// 팀 격리 사본에는 준비 스크립트와 paseo.json이 없다.
describe.skipIf(process.cwd() === '/work/repo')('worktree 준비', () => {
    beforeEach(() => {
        base = realpathSync(mkdtempSync(path.join(tmpdir(), 'academy worktree ')));
        project = path.join(base, 'my project');
        home = path.join(base, 'home folder');
        bin = path.join(base, 'bin');
        for (const folder of [path.join(project, 'scripts'), home, bin, path.join(base, 'tmp')])
            mkdirSync(folder, { recursive: true });
        copyFileSync(SCRIPT, path.join(project, SCRIPT));
        // 저장소의 버전이 올라가도 결정표의 예시는 그대로 유지한다.
        writeFileSync(path.join(project, '.nvmrc'), '24.22.1\n');
        const versions = { packageManager: 'pnpm@10.33.0', engines: { node: '>=24.22.1' } };
        writeFileSync(path.join(project, 'package.json'), JSON.stringify(versions, undefined, 4));
        for (const tool of SYSTEM_TOOLS) {
            const found = execFileSync('/bin/sh', ['-c', `command -v ${tool}`], {
                env: { PATH: '/usr/bin:/bin' },
                encoding: 'utf8',
            });
            symlinkSync(found.trim(), path.join(bin, tool));
        }
        system('Linux');
    });
    afterEach(() => {
        rmSync(base, { recursive: true, force: true });
    });

    it('WORKTREE-SETUP-01 Paseo는 저장소의 스크립트만 부른다', () => {
        expect(JSON.parse(readFileSync('paseo.json', 'utf8'))).toEqual({
            worktree: { setup: [`bash ${SCRIPT}`] },
        });
    });

    it('WORKTREE-SETUP-02 공백이 있는 경로의 루트에서 세 단계를 차례로, 다시 실행해도 같게 실행한다', () => {
        node(bin, '24.22.3');
        pnpm(bin);
        for (const ran of [setup(), setup()]) {
            expect(ran).toMatchObject({ status: 0, stderr: '', steps: STEPS });
            expect(ran.folders).toEqual([project]);
        }
    });

    it.each(STEPS.map((step, index) => ({ step, index })))(
        'WORKTREE-SETUP-03 "$step" 단계가 실패하면 바로 멈춘다',
        ({ step, index }) => {
            node(bin, '24.22.1');
            pnpm(bin, '10.33.0', step);
            const ran = setup();
            expect(ran).toMatchObject({ status: 7, steps: STEPS.slice(0, index + 1) });
            expect(ran.stderr).toContain(step);
            expect(ran.stderr).toContain(`bash ${SCRIPT}`);
        }
    );

    it.each([
        { onPath: '26.15.0', inNvm: ['24.22.1'], used: 'v24.22.1' },
        { onPath: '26.15.0', inNvm: ['24.22.3'], used: 'v26.15.0' },
        { onPath: '24.22.1', inNvm: [], used: 'v24.22.1' },
        { onPath: '24.22.0', inNvm: ['24.22.3'], used: 'v24.22.3' },
        { onPath: '9.99.99', inNvm: ['24.22.1'], used: 'v24.22.1' },
        { onPath: undefined, inNvm: ['24.22.1', '24.22.3'], used: 'v24.22.1' },
        { onPath: undefined, inNvm: ['20.20.0', '24.22.3', '26.13.1'], used: 'v24.22.3' },
        { onPath: undefined, inNvm: ['24.9.0', '24.22.3', '24.100.0'], used: 'v24.100.0' },
    ])(
        'WORKTREE-SETUP-04 PATH에 $onPath, nvm에 $inNvm이 있으면 $used를 쓴다',
        ({ onPath, inNvm, used }) => {
            if (onPath !== undefined) node(bin, onPath);
            for (const version of inNvm) nvmNode(version);
            pnpm(bin);
            expect(setup()).toMatchObject({ status: 0, stderr: '', nodes: [used] });
        }
    );

    it('WORKTREE-SETUP-04 NVM_DIR를 ~/.nvm보다 먼저 찾는다', () => {
        const moved = path.join(base, 'moved nvm');
        nvmNode('24.22.4', moved);
        nvmNode('24.22.3');
        pnpm(bin);
        expect(setup({ NVM_DIR: moved }).nodes).toEqual(['v24.22.4']);
        expect(setup({ NVM_DIR: path.join(base, 'gone') }).nodes).toEqual(['v24.22.3']);
    });

    it.each([{ inNvm: [] }, { inNvm: ['20.20.0', '24.22.0', '26.13.1'] }])(
        'WORKTREE-SETUP-05 nvm에 $inNvm만 있으면 Node.js 설치 방법을 알려 준다',
        ({ inNvm }) => {
            for (const version of inNvm) nvmNode(version);
            pnpm(bin);
            const ran = setup();
            expect(ran).toMatchObject({ status: 1, commands: [] });
            expect(ran.stderr).toContain('Node.js 24.22.1 이상이 필요합니다');
            expect(ran.stderr).toContain('nvm install 24.22.1');
        }
    );

    it.each([
        { folder: 'pnpm home', env: true },
        { folder: 'pnpm home/bin', env: true },
        { folder: 'home folder/.local/share/pnpm', env: false },
    ])('WORKTREE-SETUP-06 $folder의 pnpm을 패키지 빌드 안에서도 쓴다', ({ folder, env }) => {
        node(bin, '24.22.1');
        pnpm(bin, '9.15.0');
        pnpm(path.join(base, folder));
        const ran = setup(env ? { PNPM_HOME: path.join(base, 'pnpm home') } : {});
        expect(ran).toMatchObject({ status: 0, stderr: '', steps: STEPS, runners: [folder] });
        expect(ran.commands).toContain(INNER);
        expect(readdirSync(path.join(base, 'tmp'))).toEqual([]);
    });

    it('WORKTREE-SETUP-06 Corepack을 켜지 않고 그 안의 pnpm을 쓴다', () => {
        node(bin, '24.22.1');
        const body = `[ "$1" = pnpm ] || exit 9\nshift\n${pnpmBody('corepack')}`;
        program(path.join(bin, 'corepack'), body);
        const ran = setup();
        expect(ran).toMatchObject({ status: 0, stderr: '', steps: STEPS, runners: ['corepack'] });
        expect(readdirSync(path.join(base, 'tmp'))).toEqual([]);
    });

    it('WORKTREE-SETUP-06 프로젝트 안에서 확인한 pnpm 버전으로 판단한다', () => {
        node(bin, '24.22.3');
        const outside = 'if [ ! -f package.json ]; then echo 12.21.0; exit; fi';
        program(path.join(bin, 'pnpm'), `${outside}\n${pnpmBody('bin')}`);
        const ran = setup();
        expect(ran).toMatchObject({ status: 0, stderr: '', runners: ['bin'] });
        expect(ran.stdout).toContain('Node.js v24.22.3, pnpm 10.33.0');
    });

    it('WORKTREE-SETUP-07 쓸 수 있는 pnpm이 없으면 설치 방법을 알려 준다', () => {
        node(bin, '24.22.1');
        pnpm(bin, '9.15.0');
        const ran = setup();
        expect(ran).toMatchObject({ status: 1, commands: [] });
        expect(ran.stderr).toContain('pnpm 10.33.0');
        expect(ran.stderr).toContain('https://pnpm.io/installation');
    });

    it.each([
        { os: 'Darwin', status: 0, runners: ['homebrew/bin'] },
        { os: 'Linux', status: 1, runners: [] },
    ])('WORKTREE-SETUP-08 Homebrew는 macOS에서만 찾는다: $os', ({ os, status, runners }) => {
        system(os);
        node(path.join(base, 'homebrew/bin'), '24.22.1');
        pnpm(path.join(base, 'homebrew/bin'));
        const ran = setup({ HOMEBREW_PREFIX: path.join(base, 'homebrew') });
        expect(ran).toMatchObject({ status, runners });
    });
});
