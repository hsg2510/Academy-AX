import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const APPS = ['http://127.0.0.1:4310', 'http://127.0.0.1:4311'] as const;
const [STUDIO, LEARN] = APPS;
const FIRST_TITLE = '밑이 바뀌면 그래프는 어떻게 달라질까?';
const MIXED_TITLE = '함수마다 커지는 방식은 어떻게 다를까?';

function graphOf(page: Page): Locator {
    return page.getByRole('img', { name: '일차함수, 이차함수, 지수함수의 그래프' });
}

/** ‘관찰값’ 표에서 해당 x의 함수값들 */
function observed(page: Page, x: number): Locator {
    return page
        .getByRole('table', { name: '관찰값' })
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: String(x), exact: true }) })
        .getByRole('cell');
}

test('LEARN-GRAPH-01 계수를 바꾸면 그 함수의 선과 값만 바뀐다', async ({ page }) => {
    await page.goto(`${STUDIO}/lessons/mixed-functions-01`);
    const graph = graphOf(page);
    await expect(graph).toBeVisible();
    await expect(observed(page, 3)).toHaveText(['4', '9', '8']);
    const curves = () =>
        graph
            .locator('.learning-curve')
            .evaluateAll((lines) => lines.map((line) => line.getAttribute('points')));
    const before = await curves();
    expect(before).toHaveLength(3);

    await page.getByRole('slider', { name: '일차함수의 기울기' }).fill('2');
    await expect(graph.locator('.learning-formula')).toHaveText(['y = 2x + 1', 'y = x2', 'y = 2x']);
    await expect(observed(page, 3)).toHaveText(['7', '9', '8']);
    const after = await curves();
    expect(after[0]).not.toBe(before[0]);
    expect(after.slice(1)).toEqual(before.slice(1));
});

/** 그래프 안의 글자가 그림 밖으로 나가거나 서로 겹치는 경우를 모두 찾는다. */
function findCollisions(graph: Locator): Promise<string[]> {
    return graph.evaluate((svg) => {
        const outer = svg.getBoundingClientRect();
        const texts = [...svg.querySelectorAll('.learning-formula, .learning-axis text')]
            .filter((text) => text.matches('.learning-formula') || /^[xy]$/u.test(text.textContent))
            .map((text) => ({ name: text.textContent, box: text.getBoundingClientRect() }));
        const problems = texts.length === 5 ? [] : [`글자 ${String(texts.length)}개`];
        for (const [index, { name, box }] of texts.entries()) {
            const inside =
                box.left >= outer.left &&
                box.right <= outer.right &&
                box.top >= outer.top &&
                box.bottom <= outer.bottom;
            if (!inside) problems.push(`${name} 잘림`);
            for (const other of texts.slice(index + 1)) {
                const apart =
                    box.right <= other.box.left ||
                    other.box.right <= box.left ||
                    box.bottom <= other.box.top ||
                    other.box.bottom <= box.top;
                if (!apart) problems.push(`${name}, ${other.name} 겹침`);
            }
        }
        return problems;
    });
}

for (const width of [1280, 360]) {
    test(`LEARN-GRAPH-02 너비 ${String(width)}에서 모든 함수식과 축 이름이 보인다`, async ({
        page,
    }) => {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(`${LEARN}/lessons/mixed-functions-01`);
        await expect(graphOf(page)).toBeVisible();
        for (const key of [undefined, 'Home', 'End'] as const) {
            if (key) {
                for (const slider of await page.getByRole('slider').all()) await slider.press(key);
            }
            await expect
                .soft(graphOf(page).locator('.learning-formula').first())
                .toHaveText(key === 'End' ? 'y = 3x + 1' : 'y = x + 1');
            expect(await findCollisions(graphOf(page)), key ?? '초깃값').toEqual([]);
            const overflow = await page.evaluate(
                () => document.documentElement.scrollWidth - document.documentElement.clientWidth
            );
            expect(overflow).toBe(0);
        }
    });
}

test('LEARN-PREVIEW-28 수업마다 정한 주소에서 열고 그 수업의 정답으로 채점한다', async ({
    page,
}) => {
    for (const app of APPS) {
        for (const [path, title] of [
            ['/', FIRST_TITLE],
            ['/lessons/exponential-01', FIRST_TITLE],
            ['/lessons/mixed-functions-01', MIXED_TITLE],
        ] as const) {
            const response = await page.goto(app + path);
            expect(response?.status()).toBe(200);
            await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
        }
        for (const [option, verdict] of [
            ['일차함수', '정답입니다'],
            ['지수함수', '오답입니다'],
        ] as const) {
            await page.getByRole('radio', { name: option }).check();
            await page.getByRole('button', { name: '답 제출' }).click();
            await expect(page.getByText(verdict)).toBeVisible();
        }
        const unknown = await page.goto(`${app}/lessons/unknown`);
        expect(unknown?.status()).toBe(404);
        const refused = await page.request.post(`${app}/api/lessons/unknown/answers`, {
            data: { componentId: 'q1', answer: 'linear' },
        });
        expect(refused.status()).toBe(404);
    }
});
