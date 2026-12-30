import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const STUDIO = 'http://127.0.0.1:4310/';
const REVIEWS = '**/api/reviews';

const RENAME = '안내문에서 밑을 a라고 불러줘';
const RENAMED = 'a를 키워 보세요. x가 2일 때 y는 어떻게 달라지나요?';
const FIXED = '밑을 키워 보세요. x가 2일 때 y는 어떻게 달라지나요?';
const HIDE_POINT = '그래프에서 x가 2인 점을 빼줘';
const ADD = '슬라이더 최댓값을 5로 바꾸고 문제를 하나 추가해줘';

function input(page: Page): Locator {
    return page.getByRole('textbox', { name: '고칠 내용' });
}

function proposal(page: Page): Locator {
    return page.getByRole('region', { name: '변경 제안' });
}

function review(page: Page): Locator {
    return page.getByRole('region', { name: '문구 검토' });
}

/** ‘문구 검토’에서 이 위치의 문장 */
function warning(page: Page, place: string): Locator {
    return review(page)
        .getByRole('listitem')
        .filter({ has: page.getByRole('heading', { name: place, exact: true }) });
}

async function send(page: Page, text: string): Promise<void> {
    await input(page).fill(text);
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(proposal(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
    await page.goto(STUDIO);
});

test('LEARN-REVIEW-01 어긋난 문장을 보여 주고 적용을 막지 않는다', async ({ page }) => {
    await expect(review(page)).toHaveCount(0);
    await send(page, RENAME);
    const found = warning(page, '안내문 intro 문구');
    await expect(found).toContainText(RENAMED);
    await expect(found).toContainText('화면에는 ‘밑’이라고 적혀 있습니다.');
    await expect(found).toContainText(FIXED);
    await expect(found).not.toContainText('이번에 바꾸지 않은 문장입니다');

    await page.getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('제안을 적용했습니다')).toBeVisible();
    await expect(proposal(page)).toHaveCount(0);
    await expect(found).toContainText(RENAMED);
});

test('LEARN-REVIEW-02 이번에 바꾸지 않은 문장도 다시 검토한다', async ({ page }) => {
    await send(page, HIDE_POINT);
    await expect(
        proposal(page).getByRole('heading', { level: 3, name: /(추가|삭제|변경)$/u })
    ).toHaveText(['함수 그래프 plot 변경']);
    for (const place of ['안내문 intro 문구', '객관식 문제 q1 힌트 1번째']) {
        const found = warning(page, place);
        await expect(found).toContainText('이번에 바꾸지 않은 문장입니다');
        await expect(found).toContainText('x가 2인 값은 화면에 없습니다');
    }
    await expect(review(page).getByRole('listitem')).toHaveCount(2);
});

test('LEARN-REVIEW-03 검토를 기다리는 동안에도 적용할 수 있다', async ({ page }) => {
    const held = Promise.withResolvers<true>();
    await page.route(REVIEWS, async (route) => {
        await held.promise;
        await route.continue();
    });
    await send(page, RENAME);
    await expect(review(page)).toContainText('문구를 검토하고 있습니다');
    await page.getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('제안을 적용했습니다')).toBeVisible();
    await expect(review(page)).toContainText('문구를 검토하고 있습니다');

    held.resolve(true);
    await expect(warning(page, '안내문 intro 문구')).toBeVisible();
});

test('LEARN-REVIEW-04 검토하지 못하면 다시 검토할 수 있다', async ({ page }) => {
    await page.route(REVIEWS, (route) => route.abort());
    await send(page, RENAME);
    await expect(review(page)).toContainText('문구를 검토하지 못했습니다');
    await expect(proposal(page)).toBeVisible();

    await page.unroute(REVIEWS);
    const held = Promise.withResolvers<true>();
    await page.route(REVIEWS, async (route) => {
        await held.promise;
        await route.continue();
    });
    await page.getByRole('button', { name: '다시 검토' }).click();
    await expect(review(page)).toBeFocused();
    await expect(review(page)).toContainText('문구를 검토하고 있습니다');
    held.resolve(true);
    await expect(warning(page, '안내문 intro 문구')).toBeVisible();
});

test('LEARN-REVIEW-05 고칠 문장을 고칠 내용의 다음 줄에 넣는다', async ({ page }) => {
    await send(page, RENAME);
    await expect(warning(page, '안내문 intro 문구')).toBeVisible();
    const insert = page.getByRole('button', { name: '고칠 내용에 넣기' });
    await expect(insert).toHaveCount(0);
    await expect(review(page)).toContainText('그대로 적용할 수 있습니다');
    await page.getByRole('button', { name: '적용' }).click();

    await input(page).fill('제목도 바꿔줘');
    await insert.click();
    await expect(input(page)).toHaveValue(
        `제목도 바꿔줘\n‘안내문 intro 문구’ 문장을 다음으로 바꿔줘: ${FIXED}`
    );
    await expect(input(page)).toBeFocused();
    await expect(page.getByRole('log')).not.toContainText('제목도 바꿔줘');
});

test('LEARN-REVIEW-05 고칠 문장이 없는 경고는 이유를 넣는다', async ({ page }) => {
    await send(page, HIDE_POINT);
    await page.getByRole('button', { name: '적용' }).click();
    await warning(page, '안내문 intro 문구')
        .getByRole('button', { name: '고칠 내용에 넣기' })
        .click();
    await expect(input(page)).toHaveValue(
        '‘안내문 intro 문구’ 문장을 고쳐줘. x가 2인 값은 화면에 없습니다.'
    );
});

test('LEARN-REVIEW-06 어긋난 문장이 없으면 찾지 못했다고 알린다', async ({ page }) => {
    await send(page, ADD);
    await expect(review(page)).toContainText('어긋난 문장을 찾지 못했습니다');
    await expect(review(page)).toContainText('AI 모델을 연결하지 않아 정해 둔 문장만 검토합니다');
    await expect(review(page).getByRole('listitem')).toHaveCount(0);

    await page.getByRole('button', { name: '적용' }).click();
    await expect(page.getByText('제안을 적용했습니다')).toBeVisible();
    await expect(review(page)).toHaveCount(0);
});

test('LEARN-REVIEW-14 적용한 뒤의 경고는 적용한 자리에 남는다', async ({ page }) => {
    /** ‘문구 검토’가 적용을 알린 말과 다음 메시지 사이에 있는지 확인한다. */
    const expectInPlace = async (next: Locator): Promise<void> => {
        await expect(warning(page, '안내문 intro 문구')).toContainText(RENAMED);
        await expect(next).toBeVisible();
        const places = [page.getByText('제안을 적용했습니다'), review(page), next];
        const tops = await Promise.all(
            places.map((place) => place.evaluate((node) => node.getBoundingClientRect().top))
        );
        expect(tops).toEqual(tops.toSorted((first, second) => first - second));
    };
    await send(page, RENAME);
    await page.getByRole('button', { name: '적용' }).click();
    await expect(warning(page, '안내문 intro 문구')).toBeVisible();

    await input(page).fill('문제를 더 쉽게 바꿔줘');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByText('어느 문제를 바꿀까요?')).toBeVisible();
    await expectInPlace(page.getByRole('log').getByText('문제를 더 쉽게 바꿔줘'));

    await send(page, HIDE_POINT);
    await expect(review(page)).toHaveCount(1);
    await expect(proposal(page).getByRole('region', { name: '문구 검토' })).toBeVisible();
    await page.getByRole('button', { name: '버리기' }).click();
    await expectInPlace(page.getByText('제안을 버렸습니다'));
});
