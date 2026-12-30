import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const STUDIO = 'http://127.0.0.1:4310/';
const LEARN = 'http://127.0.0.1:4311/';

function slider(page: Page): Locator {
    return page.getByRole('slider', { name: '밑' });
}

/** ‘관찰값’ 표에서 해당 x의 y */
function observed(page: Page, x: number): Locator {
    return page
        .getByRole('table', { name: '관찰값' })
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: String(x), exact: true }) })
        .getByRole('cell');
}

/** 문제 하나의 선택지, 제출 버튼, 판정 */
function question(page: Page, range: 'x > 0' | 'x < 0' = 'x > 0'): Locator {
    return page.getByRole('group', { name: `${range}에서 밑이 커지면 함수값은?` });
}

async function box(target: Locator) {
    const found = await target.boundingBox();
    if (!found) throw new Error('화면에 보이지 않는 요소입니다.');
    return found;
}

type Box = Awaited<ReturnType<typeof box>>;

function contains(outer: Box, inner: Box): boolean {
    return (
        inner.x >= outer.x &&
        inner.y >= outer.y &&
        inner.x + inner.width <= outer.x + outer.width &&
        inner.y + inner.height <= outer.y + outer.height
    );
}

function overlaps(a: Box, b: Box): boolean {
    return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
    );
}

async function answer(target: Locator, option: string): Promise<void> {
    await target.getByRole('radio', { name: option }).check();
    await target.getByRole('button', { name: '답 제출' }).click();
}

test('LEARN-PREVIEW-01 밑을 바꾸면 화면의 그래프와 관찰값이 함께 바뀐다', async ({ page }) => {
    await page.goto(STUDIO);
    await expect(observed(page, 2)).toHaveText('4');
    await expect(observed(page, -1)).toHaveText('0.5');
    const curve = page.locator('.learning-curve');
    const before = await curve.getAttribute('points');

    await slider(page).fill('3');
    await expect(page.locator('output')).toHaveText('3');
    await expect(observed(page, 2)).toHaveText('9');
    await expect(observed(page, -1)).toHaveText('약 0.333');
    await expect(page.getByRole('img', { name: '밑이 3인 지수함수의 그래프' })).toBeVisible();
    expect(await curve.getAttribute('points')).not.toBe(before);
});

test('LEARN-PREVIEW-02 다른 화면에서 실행한 같은 수업은 바뀌지 않는다', async ({ context }) => {
    const [first, second, learn] = [
        await context.newPage(),
        await context.newPage(),
        await context.newPage(),
    ];
    await first.goto(STUDIO);
    await second.goto(STUDIO);
    await learn.goto(LEARN);

    await slider(first).fill('3');
    await expect(observed(first, 2)).toHaveText('9');
    await expect(observed(second, 2)).toHaveText('4');
    await expect(observed(learn, 2)).toHaveText('4');
});

test('LEARN-PREVIEW-04 새로 시작하면 바꾼 밑과 제출한 답이 처음 상태로 돌아간다', async ({
    page,
}) => {
    await page.goto(STUDIO);
    await slider(page).fill('3');
    await answer(question(page), '증가한다');
    await expect(page.getByText('정답입니다')).toBeVisible();

    await page.getByRole('button', { name: '새로 시작' }).click();
    await expect(slider(page)).toHaveValue('2');
    await expect(observed(page, 2)).toHaveText('4');
    await expect(question(page).getByRole('radio', { name: '증가한다' })).not.toBeChecked();
    await expect(page.getByText('정답입니다')).toHaveCount(0);

    // 새로 시작한 수업도 계속 조작할 수 있다.
    await slider(page).fill('4');
    await expect(observed(page, 2)).toHaveText('16');
});

test('LEARN-PREVIEW-05 두 앱에서 제출한 답의 판정을 보여 준다', async ({ page }) => {
    for (const url of [STUDIO, LEARN]) {
        await page.goto(url);
        await answer(question(page), '증가한다');
        await expect(page.getByText('정답입니다')).toBeVisible();
        await answer(question(page), '감소한다');
        await expect(page.getByText('오답입니다')).toBeVisible();
    }
});

for (const { id, secretCount, keys } of [
    { id: 'exponential-01', secretCount: 4, keys: ['up', 'down'] },
    { id: 'mixed-functions-01', secretCount: 2, keys: ['linear'] },
]) {
    test(`LEARN-PREVIEW-10 학생 브라우저가 받은 ${id} 수업에 정답이 없다`, async ({ page }) => {
        const lesson = JSON.parse(readFileSync(`contents/${id}.json`, 'utf8')) as {
            title: string;
            assessment: {
                key: { correctOptionId: string };
                hints: string[];
                explanation: string;
            }[];
        };
        const secrets = lesson.assessment.flatMap(({ hints, explanation }) => [
            ...hints,
            explanation,
        ]);
        expect(secrets).toHaveLength(secretCount);
        expect(lesson.assessment.map(({ key }) => key.correctOptionId)).toEqual(keys);

        const bodies: Promise<string>[] = [];
        page.on('response', (response) => {
            bodies.push(response.text());
        });
        await page.goto(`${LEARN}lessons/${id}`, { waitUntil: 'networkidle' });
        const received = await Promise.all(bodies);
        // 기록이 비어서 통과하는 일이 없도록 공개된 문장이 있는지 먼저 확인한다.
        expect(received.some((body) => body.includes(lesson.title))).toBe(true);
        for (const body of received) {
            for (const secret of secrets) expect(body).not.toContain(secret);
            for (const key of keys) {
                expect(body).not.toMatch(
                    new RegExp(String.raw`correctOptionId\W{1,8}${key}\b`, 'u')
                );
            }
        }
    });
}

test('LEARN-PREVIEW-18 키보드만으로 조작하고 답을 제출한다', async ({ page }) => {
    await page.goto(LEARN);
    await page.keyboard.press('Tab');
    await expect(slider(page)).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(slider(page)).toHaveValue('2.1');

    await page.keyboard.press('Tab');
    await expect(question(page).getByRole('radio', { name: '증가한다' })).toBeFocused();
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    const submit = question(page).getByRole('button', { name: '답 제출' });
    await expect(submit).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('정답입니다')).toBeVisible();
    await expect(submit).toBeFocused();
});

test('LEARN-PREVIEW-25 한 문제의 답과 판정은 다른 문제에 영향을 주지 않는다', async ({ page }) => {
    await page.goto(LEARN);
    const first = question(page, 'x > 0');
    const second = question(page, 'x < 0');
    await answer(first, '증가한다');
    await expect(first.getByRole('status')).toHaveText('정답입니다');
    await expect(second.getByRole('status')).toHaveText('');
    await expect(second.getByRole('radio', { checked: true })).toHaveCount(0);

    await answer(second, '증가한다');
    await expect(second.getByRole('status')).toHaveText('오답입니다');
    await answer(second, '감소한다');
    await expect(second.getByRole('status')).toHaveText('정답입니다');
    await expect(first.getByRole('radio', { name: '증가한다' })).toBeChecked();
    await expect(first.getByRole('status')).toHaveText('정답입니다');
});

for (const width of [1280, 360]) {
    test(`LEARN-PREVIEW-26 너비 ${String(width)}에서 축 이름과 함수식이 보인다`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(LEARN);
        for (const base of ['2', '1.2', '4']) {
            await slider(page).fill(base);
            const graph = page.getByRole('img', { name: `밑이 ${base}인 지수함수의 그래프` });
            await expect(graph).toHaveAccessibleDescription(`y는 ${base}의 x제곱`);
            const formula = graph.locator('.learning-formula');
            await expect(formula).toHaveText(`y = ${base}x`);

            const outer = await box(graph);
            const label = await box(formula);
            const x = await box(graph.locator('.learning-axis text', { hasText: 'x' }));
            const y = await box(graph.locator('.learning-axis text', { hasText: 'y' }));
            for (const inner of [label, x, y]) expect(contains(outer, inner)).toBe(true);
            expect(overlaps(label, x)).toBe(false);
            expect(overlaps(label, y)).toBe(false);
            const highest = await box(graph.locator('.learning-dot').last());
            expect(label.y + label.height).toBeLessThan(highest.y);
        }
    });
}

test('LEARN-PREVIEW-21 휴대폰 너비에서 가로로 넘치지 않는다', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const url of [STUDIO, LEARN]) {
        await page.goto(url);
        await expect(slider(page)).toBeVisible();
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBe(0);
        const margins = await page.locator('.learning-lesson').evaluate((lesson) => {
            const { left, right, top, bottom } = lesson.getBoundingClientRect();
            const { clientWidth, scrollHeight } = document.documentElement;
            return [left, clientWidth - right, top + scrollY, scrollHeight - bottom - scrollY];
        });
        for (const margin of margins) expect(margin).toBeGreaterThanOrEqual(16);
    }
});
