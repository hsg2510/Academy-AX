import { statSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const mapUrl = new URL('../../docs/project-map.html', import.meta.url);
const titles = ['전체 구조', 'Slack 배정', '업무 실행', '팀 지식', '공개 조사', 'UX 디자인'];

test('AX-MAP-01 오프라인에서 모든 흐름의 단계별 설명과 구현 파일을 확인한다', async ({
    page,
    context,
}) => {
    await context.setOffline(true);
    await page.goto(mapUrl.href);
    const links = page.locator('nav a');
    const nodes = page.locator('.node');
    const detail = page.locator('#detail');
    await expect(links).toHaveCount(titles.length);
    for (const [index, title] of titles.entries()) {
        await links.nth(index).click();
        await expect(page.locator('h1')).toContainText(title);
        await expect(nodes).toHaveCount(6);
        const descriptions = new Set<string>();
        for (const node of await nodes.all()) {
            await node.click();
            await expect(node).toHaveAttribute('aria-pressed', 'true');
            await expect(detail).toBeVisible();
            await expect(detail.locator('h2')).toHaveText(
                (await node.locator('b').textContent()) ?? ''
            );
            const body = detail.locator('p');
            await expect(body).not.toBeEmpty();
            descriptions.add((await body.textContent()) ?? '');
            const sources = detail.locator('a.source');
            await expect(sources.first()).toBeVisible();
            for (const source of await sources.all()) {
                const href = await source.getAttribute('href');
                if (href === null || href === '') throw new Error('구현 경로 누락');
                expect(statSync(new URL(href, mapUrl)).isFile(), href).toBe(true);
            }
        }
        expect(descriptions.size).toBe(6);
    }
});

test('AX-MAP-02 작은 화면에서 선택을 복원하고 잘못된 위치는 전체 구조로 돌아간다', async ({
    page,
}) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(mapUrl.href);
    const heading = page.locator('h1');
    await expect(heading).toContainText('전체 구조');
    await page.locator('nav a').last().click();
    await expect(heading).toContainText('UX 디자인');
    const step = page.locator('.node').last();
    await step.click();
    await expect(step).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(heading).toContainText('UX 디자인');
    await expect(step).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        375
    );
    await page.goto(mapUrl.href + '#missing/99');
    await expect(heading).toContainText('전체 구조');
});

test('AX-MAP-03 요청별 경로와 명세 원문이 연결된다', async ({ page }) => {
    await page.goto(mapUrl.href);
    const branches = page.locator('.branches a');
    await expect(branches).toHaveCount(5);
    for (const [index, title] of titles.slice(1).entries()) {
        await branches.nth(index).click();
        await expect(page.locator('h1')).toHaveText(title);
    }
    const groups = page.locator('#catalog details');
    await expect(groups).toHaveCount(5);
    for (const group of await groups.all()) {
        await group.locator('summary').click();
        await expect(group.locator('li').first()).toBeVisible();
        await expect(group.locator('a')).toHaveCount(2);
        for (const link of await group.locator('a').all()) {
            const path = await link.getAttribute('href');
            if (path === null || path === '') throw new Error('문서 경로 누락');
            expect(statSync(new URL(path, mapUrl)).isFile()).toBe(true);
        }
    }
});
