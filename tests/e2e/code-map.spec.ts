import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const publishedMap = new URL('../../docs/code-map.html', import.meta.url);
let mapUrl = publishedMap;
let snapshot: string | undefined;

test.beforeAll(() => {
    if (process.cwd() === '/work/repo') return;
    // Completion runs these tests before publishing. Build and inspect the same source snapshot.
    snapshot = mkdtempSync(path.join(tmpdir(), 'ax-map-snapshot-'));
    const { html, build } = prepareMap(snapshot);
    build();
    mapUrl = pathToFileURL(html);
});

test.afterAll(() => {
    if (snapshot !== undefined) rmSync(snapshot, { recursive: true, force: true });
});

async function checkSource(page: Page) {
    const path = page.locator('#path');
    await expect(path).toContainText(/team\/[\w/]+\.py:\d+/);
    const pathText = await path.textContent();
    const match = pathText?.match(/(team\/[\w/]+\.py):(\d+)/);
    if (match?.[1] === undefined || match[2] === undefined) throw new Error('소스 위치 누락');
    const key = match[1];
    const lines = readFileSync(new URL('../' + key, page.url()), 'utf8').split('\n');
    const declaration = lines[Number(match[2]) - 1]?.trim();
    if (declaration === undefined || declaration === '') throw new Error('소스 위치 오류');
    await expect(page.locator('#source pre')).toContainText(declaration);
}

test('AX-CODE-01 오프라인에서 기능별 구현 위치, 상태, 실패 처리와 테스트를 추적한다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await page.goto(mapUrl.href);
    await checkFlows(page);
});

async function checkFlows(page: Page) {
    const features = await page.locator('.feature').all();
    expect(features.length).toBeGreaterThanOrEqual(10);
    const titles = new Set<string>();
    for (const feature of features) {
        await feature.click();
        titles.add((await page.locator('h1').textContent()) ?? '');
        await expect(page.locator('#state')).toHaveText(/\S/);
        await expect(page.locator('#failure')).toHaveText(/\S/);
        const calls = await page.locator('.call').all();
        expect(calls.length).toBeGreaterThan(0);
        for (const call of calls) {
            await call.click();
            await checkSource(page);
        }
        const tests = page.locator('#tests button');
        if ((await tests.count()) === 0) {
            await expect(page.locator('#tests')).toContainText('연결된 테스트가 없습니다.');
            continue;
        }
        await tests.first().click();
        await expect(page.locator('#source pre')).toContainText(/def test/);
        await checkSource(page);
    }
    expect(titles.size).toBe(features.length);
}

test('AX-CODE-02 함수에서 기능을 찾고 위치 복원과 잘못된 검색 및 주소를 처리한다', async ({
    page,
}) => {
    await page.goto(mapUrl.href);
    const search = page.locator('#search');
    const results = page.locator('#results');
    await search.fill('does_not_exist_123456789');
    await expect(results.locator('button')).toHaveCount(0);
    await expect(results).toHaveText(/\S/);
    await search.fill('enqueue');
    await results.locator('button').filter({ hasText: 'work.enqueue' }).first().click();
    const symbol = page.locator('#symbol');
    await expect(symbol).toContainText('enqueue');
    await page.locator('#related button[aria-pressed=false]').first().click();
    await expect(page.locator('h1')).toHaveText('대기열과 실패 격리');
    await expect(symbol).toContainText('enqueue');
    const heading = page.locator('h1');
    const title = await heading.textContent();
    if (title === null || title === '') throw new Error('기능 이름 누락');
    await page.reload();
    await expect(heading).toHaveText(title);
    await expect(symbol).toContainText('enqueue');
    await expect(page.locator('#source pre')).toContainText('def enqueue(');
    await page.goto(mapUrl.href + '#missing/99');
    await expect(heading).toContainText('Slack 요청 배정');
});

test('AX-CODE-04 모듈별 탐색과 파일 주소 복원, 모바일 헤더', async ({ page }) => {
    await page.goto(mapUrl.href);
    await page.getByRole('button', { name: '모듈 지도', exact: true }).click();
    await page
        .locator('#modules .filename')
        .filter({ hasText: 'team/dispatch.py' })
        .first()
        .click();
    await page.locator('#outgoing button').filter({ hasText: 'team/work.py' }).click();
    await page.reload();
    await expect(page.locator('#symbol')).toHaveText('team/work.py');
    await page.locator('#module summary').click();
    await page.locator('#incoming button').filter({ hasText: 'team/dispatch.py' }).click();
    await expect(page.locator('#symbol')).toHaveText('team/dispatch.py');
    await page.locator('#wide').click();
    await expect(page.locator('#flow')).toBeHidden();
    await page.setViewportSize({ width: 375, height: 812 });
    await expect(page.locator('#flow')).toBeVisible();
    const revision = await page.locator('#revision').boundingBox();
    const header = await page.locator('header').boundingBox();
    if (revision === null || header === null) throw new Error('버전 표시 누락');
    expect(revision.height).toBeLessThan(header.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375
    );
});

test('AX-CODE-05 로컬 Hermes 세션과 역할 설정을 오프라인에서 읽는다', async ({ page, context }) => {
    await context.setOffline(true);
    await page.goto(mapUrl.href + '#runtime/runtime._drive');
    await expect(page.locator('#revision')).toContainText('로컬');
    await page.locator('.call').filter({ hasText: 'session.converse' }).click();
    await expect(page.locator('#source pre')).toContainText('install_role(');
    await page.locator('.feature').filter({ hasText: 'Hermes 역할' }).click();
    await page.locator('.call').filter({ hasText: 'invoke.check_tools' }).click();
    await expect(page.locator('#source pre')).toContainText('unexpected tool exposure');
    for (const path of ['team/roles/config.yaml', 'team/skills/ax-work/SKILL.md']) {
        await page.locator('#resources button').filter({ hasText: path }).click();
        await expect(page.locator('#source pre')).toHaveText(
            readFileSync(new URL('../' + path, mapUrl), 'utf8')
        );
    }
});

function prepareMap(root: string) {
    for (const folder of ['team', 'scripts/code-map', 'docs/specs']) {
        cpSync(new URL('../' + folder, publishedMap), path.join(root, folder), { recursive: true });
    }
    const build = () => execFileSync('python3', ['-B', 'scripts/code-map/build.py'], { cwd: root });
    return { html: path.join(root, 'docs/code-map.html'), build };
}

async function withLocalMap(run: (root: string, html: string, build: () => void) => Promise<void>) {
    test.skip(process.cwd() === '/work/repo', '승인본에는 로컬 갱신 입력이 없습니다.');
    const root = mkdtempSync(path.join(tmpdir(), 'ax-map-build-'));
    try {
        const { html, build } = prepareMap(root);
        await run(root, html, build);
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
}

test('AX-CODE-08 수동 새로고침 뒤 위치를 복원하고 HTML만 복사해도 탐색할 수 있다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await withLocalMap(async (root, html, build) => {
        const standalone = path.join(root, 'standalone.html');
        const runtime = path.join(root, 'team/runtime.py');
        const address = pathToFileURL(html).href + '#runtime/runtime._drive';
        const source = page.locator('#source pre');
        const marker = '# AX-CODE-08 changed source';
        build();
        expect(existsSync(path.join(root, 'docs/code-map.live.css'))).toBe(false);
        expect(readFileSync(html, 'utf8')).not.toContain('code-map.live.css');
        await page.goto(address);
        await expect(source).toContainText('def _drive(');
        await expect(source).not.toContainText(marker);
        const original = readFileSync(runtime, 'utf8');
        const updated = original.replace(/^(def _drive\(.*\):)$/m, '$1\n    ' + marker);
        expect(updated !== original).toBe(true);
        writeFileSync(runtime, updated);
        expect(readFileSync(html, 'utf8')).not.toContain(marker);
        build();
        await expect(source).not.toContainText(marker);
        await page.reload();
        await expect(source).toContainText(marker);
        await expect(page).toHaveURL(address);
        await expect(page.locator('h1')).toHaveText('에이전트 실행 루프');
        await expect(page.locator('#symbol')).toContainText('runtime._drive');

        cpSync(html, standalone);
        await page.goto(pathToFileURL(standalone).href);
        await page.locator('.feature').filter({ hasText: '에이전트 실행 루프' }).click();
        await page.locator('.call').filter({ hasText: 'runtime._drive' }).click();
        await expect(source).toContainText(marker);
    });
});

test('AX-CODE-13 자동 발견한 진입점의 조건과 반환값을 갱신하고 호출된 함수를 연다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await withLocalMap(async (root, html, build) => {
        const probe = path.join(root, 'team/map_probe.py');
        const update = (threshold: number, result: number) => {
            writeFileSync(
                probe,
                `def _format(value):
    return str(value)


def export_report(value):
    if value > ${String(threshold)}:
        return ${String(result)}
    return _format(value)
`
            );
            build();
        };
        update(17, 813);
        await page.goto(pathToFileURL(html).href);
        await expect(
            page.locator('details .discovered').filter({ hasText: 'export_report' })
        ).toHaveCount(1);
        await page.locator('#search').fill('export_report');
        await page
            .locator('#results button')
            .filter({ hasText: 'map_probe.export_report' })
            .click();
        await expect(page.locator('#kind')).toContainText('자동 발견');
        await expect(page.locator('#symbol')).toHaveText('map_probe.export_report');
        await expect(page.locator('#spec')).toBeHidden();
        await expect(page.locator('#tests button')).toHaveCount(0);
        for (const selector of ['#summary', '#description', '#source pre']) {
            await expect(page.locator(selector)).toContainText('value > 17');
            await expect(page.locator(selector)).toContainText('813');
        }
        const selected = page.url();
        update(29, 927);
        await page.reload();
        for (const selector of ['#summary', '#description', '#source pre']) {
            await expect(page.locator(selector)).toContainText('value > 29');
            await expect(page.locator(selector)).toContainText('927');
            await expect(page.locator(selector)).not.toContainText('value > 17');
        }
        await expect(page).toHaveURL(selected);
        await page.getByRole('button', { name: '단계별 설명' }).click();
        await expect(page.locator('#story')).toContainText('value > 29');
        await page.locator('#story button').filter({ hasText: 'map_probe._format' }).click();
        await expect(page.locator('#description')).toContainText('str(value)');
        await page.getByRole('button', { name: '호출 트리' }).click();
        await page.locator('.call').filter({ hasText: 'map_probe._format' }).click();
        await expect(page.locator('#symbol')).toHaveText('map_probe._format');
        await expect(page.locator('#source pre')).toContainText('return str(value)');
    });
});

test('AX-CODE-16 자동 연결된 함수를 기존 업무에서 열어 연결 근거와 해설 출처를 확인한다', async ({
    page,
    context,
}) => {
    test.skip(process.cwd() === '/work/repo', '승인본에는 로컬 자동 연결 기능이 없습니다.');
    await context.setOffline(true);
    await page.goto(mapUrl.href);
    await page.locator('#search').fill('session.send');
    await page.locator('#results button').filter({ hasText: 'session.send' }).click();
    await expect(page.locator('h1')).toHaveText('Hermes 대화와 도구');
    const selected = page.locator('.call[aria-pressed=true]');
    await expect(selected).toBeVisible();
    await expect(selected).toContainText('session.send');
    await expect(selected).toContainText(/직접 호출|업무 연관|호출자/);
    await expect(page.locator('#kind')).toContainText(/AI 해설|정적 분석/);
    await expect(page.locator('#summary')).toHaveText(/\S/);
    await expect(page.locator('#symbol')).toHaveText('session.send');
    await expect(page.locator('#source pre')).toContainText('channel.send_bytes(raw)');
    await checkSource(page);
    await expect(page.locator('#units button[aria-pressed=true]')).toContainText(
        '대화 메시지 송수신'
    );
    await page.locator('#siblings button').filter({ hasText: 'session.receive' }).click();
    await expect(page.locator('#symbol')).toHaveText('session.receive');
    await checkSource(page);
    await page.goto(mapUrl.href + '#auto-session.send/session.send');
    await expect(page.locator('#symbol')).toHaveText('session.send');
    await expect(page.locator('h1')).toHaveText('Hermes 대화와 도구');
});

test('AX-CODE-19 직전 생성과 비교해 직접 수정한 단계와 영향을 받는 호출자를 구분한다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await withLocalMap(async (root, html, build) => {
        build();
        const session = path.join(root, 'team/session.py');
        const original = readFileSync(session, 'utf8');
        const before = 'len(raw) > MAX_FRAME';
        const after = 'len(raw) > 1234';
        expect(original).toContain(before);
        writeFileSync(session, original.replace(before, after));
        build();

        await page.goto(pathToFileURL(html).href + '#session/session.send');
        const modified = page
            .locator('.call[data-change=modified]')
            .filter({ hasText: 'session.send' });
        const caller = page
            .locator('.call[data-change=impact]')
            .filter({ hasText: 'session._serve' });
        await expect(modified).toBeVisible();
        await expect(caller).toBeVisible();
        await caller.click();
        await expect(page.locator('#symbol')).toHaveText('session._serve');
        await page.locator('#changesToggle').click();
        const changes = page.locator('#changes');
        await expect(changes).toContainText('직전 생성');
        const target = changes.locator('button[data-key="session.send"]').first();
        await expect(target).toBeVisible();
        await target.click();
        await page.locator('#changesClose').click();
        await expect(page.locator('#symbol')).toHaveText('session.send');
        await expect(page.locator('#source pre')).toContainText(after);
        await expect(page.locator('#source pre')).not.toContainText(before);
    });
});

test('AX-CODE-21 일부 단계와 근거가 빠진 대기열에서 남아 있는 구현을 탐색한다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await withLocalMap(async (root, html, build) => {
        // Keep a single known test reference even after the completion step discovers others.
        execFileSync(
            'python3',
            [
                '-B',
                '-c',
                `
import json
from pathlib import Path
core = Path('scripts/code-map/core.json')
rows = json.loads(core.read_text())
queue = next(f for f in rows if f['id'] == 'queue')
queue['tests'] = ['test_delivery.Queue.test_failure_does_not_block_next_job']
queue['spec'] = 'AX-HERMES-03'
if not any(n[1] == 'work._handle_queued' for n in queue['nodes']):
    queue['nodes'].append([0, 'work._handle_queued', '대기열', '담당자 확인'])
core.write_text(json.dumps(rows))
`,
            ],
            { cwd: root }
        );
        rmSync(path.join(root, 'team/test_delivery.py'), { force: true });
        rmSync(path.join(root, 'docs/specs/hermes-runtime.md'), { force: true });
        const work = path.join(root, 'team/work.py');
        const original = readFileSync(work, 'utf8');
        const renamed = original.replace('def _handle_queued(', 'def _renamed_handler(');
        if (renamed !== original) writeFileSync(work, renamed);
        build();

        await page.goto(pathToFileURL(html).href + '#queue/work.enqueue');
        await page.locator('#warnings summary').click();
        await expect(page.locator('#warnings')).toContainText('work._handle_queued');
        await expect(page.locator('#spec')).toBeHidden();
        await expect(page.locator('#tests button')).toHaveCount(0);
        await expect(page.locator('#tests')).toContainText('연결된 테스트가 없습니다.');
        await expect(page.locator('.call[data-key="work._handle_queued"]')).toHaveCount(0);
        await expect(page.locator('.call[data-key="work.enqueue"]')).toBeVisible();
        await expect(page.locator('#source pre')).toContainText('def enqueue(');
        await checkSource(page);
        await page.locator('.call[data-key="jobs.deliver"]').click();
        await expect(page.locator('#symbol')).toHaveText('jobs.deliver');
        await checkSource(page);
    });
});
