import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const STUDIO = 'http://127.0.0.1:4310/';
const LEARN = 'http://127.0.0.1:4311/';

const ADD = '슬라이더 최댓값을 5로 바꾸고 문제를 하나 추가해줘';
const REMOVE = '첫 번째 문제를 삭제해줘';
const FAIL = '밑의 최솟값을 0으로 바꿔줘';
const VAGUE = '문제를 더 쉽게 바꿔줘';
const VAGUE_REPLY = '어느 문제를 바꿀까요? 문제의 순서와 바꿀 내용을 함께 적어 주세요.';

function input(page: Page): Locator {
    return page.getByRole('textbox', { name: '고칠 내용' });
}

function proposal(page: Page): Locator {
    return page.getByRole('region', { name: '변경 제안' });
}

function slider(page: Page): Locator {
    return page.getByRole('slider', { name: '밑' });
}

test.beforeEach(async ({ page }) => {
    await page.goto(STUDIO);
});

/** 미리보기나 Learn에 보이는 객관식 문제 */
function questions(page: Page): Locator {
    return page.getByRole('group', { name: /에서 밑이 커지면 함수값은\?$/u });
}

const sendButton = (page: Page): Locator => page.getByRole('button', { name: '보내기' });

async function send(page: Page, text: string): Promise<void> {
    await input(page).fill(text);
    await sendButton(page).click();
}

async function openProposal(page: Page): Promise<void> {
    await send(page, ADD);
    await expect(proposal(page)).toBeVisible();
}

test('LEARN-AUTHOR-01 부분 수정을 요청하면 바뀐 항목과 미리보기를 보여 준다', async ({ page }) => {
    await openProposal(page);
    // 제안이 길어도 첫 번째 변경부터 보인다.
    const items = proposal(page).getByRole('listitem');
    await expect(items.first().getByRole('heading')).toBeInViewport();
    await expect(items).toHaveCount(2);
    const variable = items.filter({ hasText: '변수 base 변경' });
    await expect(variable.getByRole('term')).toHaveText('최댓값');
    await expect(variable.locator('del')).toHaveText('이전 값 4');
    await expect(variable.locator('ins')).toHaveText('새 값 5');

    const added = items.filter({ hasText: '객관식 문제 q3 추가' });
    const answer = added
        .locator('dl > div')
        .filter({ has: page.getByText('정답', { exact: true }) });
    await expect(answer.locator('ins')).toHaveText('새 값 변하지 않는다');
    // 종류와 버전처럼 제목에 드러난 값은 적지 않는다.
    await expect(added.getByRole('term')).toHaveText([
        '위치',
        '질문',
        '선택지',
        '힌트',
        '해설',
        '정답',
    ]);
    await expect(added.getByText('객관식 문제 q2 다음')).toBeVisible();
    await expect(proposal(page).getByText('그대로인 항목')).toHaveText(
        '그대로인 항목: 안내문 intro, 함수 그래프 plot, 슬라이더 control, 객관식 문제 q1, 객관식 문제 q2'
    );

    await expect(proposal(page)).toContainText('정답과 해설이 맞는지는 자동으로 검토하지 않으니');

    await expect(page.getByRole('banner')).toContainText('제안 미리보기');
    await expect(questions(page)).toHaveCount(3);
    await expect(slider(page)).toHaveAttribute('max', '5');
});

test('LEARN-AUTHOR-01 앞선 대화가 길어도 첫 번째로 바뀐 항목부터 보인다', async ({ page }) => {
    for (const count of [1, 2, 3, 4]) {
        await send(page, VAGUE);
        await expect(page.getByText(VAGUE_REPLY)).toHaveCount(count);
    }
    await openProposal(page);
    await expect(proposal(page).getByRole('heading', { level: 3 }).first()).toBeInViewport();
});

test('LEARN-AUTHOR-03 적용한 제안이 다음 요청의 기준이 된다', async ({ page }) => {
    await openProposal(page);
    await slider(page).fill('5');
    await page.getByRole('button', { name: '적용' }).click();
    await expect(proposal(page)).toHaveCount(0);
    await expect(page.getByText('제안을 적용했습니다')).toBeVisible();
    await expect(slider(page)).toHaveValue('5');
    await expect(input(page)).toBeFocused();

    await send(page, REMOVE);
    await expect(proposal(page).getByRole('heading', { level: 3 })).toHaveText([
        '객관식 문제 q1 삭제',
    ]);
    await expect(questions(page)).toHaveCount(2);
    await expect(slider(page)).toHaveAttribute('max', '5');
});

test('LEARN-AUTHOR-04 제안을 버리면 제안 전의 수업으로 돌아간다', async ({ page }) => {
    await openProposal(page);
    await page.getByRole('button', { name: '버리기' }).click();
    await expect(proposal(page)).toHaveCount(0);
    await expect(page.getByText('제안을 버렸습니다')).toBeVisible();
    await expect(questions(page)).toHaveCount(2);
    await expect(slider(page)).toHaveAttribute('max', '4');
});

test('LEARN-AUTHOR-05 검사에 실패한 제안은 미리보기와 수업을 바꾸지 않는다', async ({ page }) => {
    await slider(page).fill('3');
    await send(page, FAIL);
    await expect(page.getByText('수업 검사를 통과하지 못해 반영하지 않았습니다')).toBeVisible();
    await expect(page.getByText('지수함수의 밑은 0보다 커야 합니다')).toBeVisible();
    await expect(proposal(page)).toHaveCount(0);
    await expect(slider(page)).toHaveValue('3');
    await expect(slider(page)).toHaveAttribute('min', '1.2');
});

test('LEARN-AUTHOR-10 모호한 요청에는 되묻고 수업을 바꾸지 않는다', async ({ page }) => {
    await slider(page).fill('3');
    await send(page, VAGUE);
    await expect(page.getByText(VAGUE_REPLY)).toBeVisible();
    await expect(proposal(page)).toHaveCount(0);
    await expect(questions(page)).toHaveCount(2);
    await expect(slider(page)).toHaveValue('3');
});

test('LEARN-AUTHOR-11 응답을 기다리는 동안 요청을 다시 보내지 않는다', async ({ page }) => {
    let received = 0;
    const gate = Promise.withResolvers<boolean>();
    await page.route('**/api/proposals', async (route) => {
        received += 1;
        await gate.promise;
        await route.continue();
    });
    await send(page, ADD);
    await expect(page.getByText('제안을 만들고 있습니다')).toBeVisible();
    await expect(sendButton(page)).toHaveAttribute('aria-disabled', 'true');
    await input(page).fill(REMOVE);
    await input(page).press('Enter');
    await expect(input(page)).toHaveValue(REMOVE);
    gate.resolve(true);
    await expect(proposal(page)).toBeVisible();
    expect(received).toBe(1);
});

test('LEARN-AUTHOR-12 서버에 연결하지 못하면 입력한 요청을 남긴다', async ({ page }) => {
    await slider(page).fill('3');
    await page.route('**/api/proposals', (route) => route.abort());
    await send(page, ADD);
    await expect(page.getByText('서버에 연결하지 못했습니다. 다시 보내 주세요.')).toBeVisible();
    await expect(input(page)).toHaveValue(ADD);
    await expect(questions(page)).toHaveCount(2);
    await expect(slider(page)).toHaveValue('3');

    await page.unroute('**/api/proposals');
    await input(page).press('Enter');
    await expect(proposal(page)).toBeVisible();
});

test('LEARN-AUTHOR-12 기다리는 동안 새로 적은 글은 연결에 실패해도 남긴다', async ({ page }) => {
    const gate = Promise.withResolvers<boolean>();
    await page.route('**/api/proposals', async (route) => {
        await gate.promise;
        await route.abort();
    });
    await send(page, ADD);
    await expect(input(page)).toHaveValue('');
    await input(page).fill(REMOVE);
    gate.resolve(true);
    await expect(page.getByText('서버에 연결하지 못했습니다. 다시 보내 주세요.')).toBeVisible();
    await expect(input(page)).toHaveValue(REMOVE);
});

test('LEARN-AUTHOR-13 제안을 결정하기 전에는 새 요청을 보낼 수 없다', async ({ page }) => {
    await openProposal(page);
    const before = await proposal(page).textContent();
    await input(page).fill(REMOVE);
    await input(page).press('Enter');
    await expect(page.getByText('제안을 적용하거나 버린 뒤에 보낼 수 있습니다')).toBeVisible();
    await expect(sendButton(page)).toHaveAttribute('aria-disabled', 'true');
    await expect(input(page)).toHaveValue(REMOVE);
    await expect(proposal(page)).toHaveText(before ?? '');
});

test('LEARN-AUTHOR-14 제안에서 추가한 문제를 미리보기에서 채점한다', async ({ page }) => {
    await openProposal(page);
    const added = page.getByRole('group', { name: 'x = 0에서 밑이 커지면 함수값은?' });
    for (const [option, verdict] of [
        ['변하지 않는다', '정답입니다'],
        ['증가한다', '오답입니다'],
    ] as const) {
        await added.getByRole('radio', { name: option }).check();
        await added.getByRole('button', { name: '답 제출' }).click();
        await expect(added.getByRole('status')).toHaveText(verdict);
    }
});

test('LEARN-AUTHOR-15 Studio에서 적용한 제안은 Learn과 수업 파일을 바꾸지 않는다', async ({
    page,
    context,
}) => {
    await openProposal(page);
    await page.getByRole('button', { name: '적용' }).click();
    await expect(questions(page)).toHaveCount(3);

    const learn = await context.newPage();
    await learn.goto(LEARN);
    await page.reload();
    for (const screen of [learn, page]) {
        await expect(questions(screen)).toHaveCount(2);
        await expect(slider(screen)).toHaveAttribute('max', '4');
    }
});

test('LEARN-AUTHOR-16 쓸 수 없는 요청은 보내지 않고 이유를 보여 준다', async ({ page }) => {
    await send(page, '   ');
    await expect(page.getByText('고칠 내용을 적어 주세요')).toBeVisible();
    await send(page, '가'.repeat(501));
    const problem = '500자까지 적을 수 있습니다. 지금은 501자입니다.';
    await expect(page.getByText(problem)).toBeVisible();
    await expect(input(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(input(page)).toHaveAccessibleDescription(problem);
    await expect(input(page)).toHaveValue('가'.repeat(501));
    await expect(page.getByRole('log')).toHaveText('');

    await input(page).fill('가'.repeat(500));
    await expect(page.getByText(problem)).toHaveCount(0);
    await expect(input(page)).toHaveAttribute('aria-invalid', 'false');
});

for (const width of [1280, 360]) {
    test(`LEARN-AUTHOR-17 너비 ${String(width)}에서 채팅과 미리보기의 위치`, async ({ page }) => {
        await page.setViewportSize({ width, height: 740 });
        await openProposal(page);
        const chat = await page.getByRole('complementary', { name: '제작 채팅' }).boundingBox();
        const preview = await page.getByRole('main').boundingBox();
        if (!chat || !preview) throw new Error('화면에 보이지 않는 영역이 있습니다.');
        if (width === 1280) expect(chat.x + chat.width).toBeLessThanOrEqual(preview.x);
        else expect(chat.y + chat.height).toBeLessThanOrEqual(preview.y);
        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow).toBe(0);
    });
}

test('LEARN-AUTHOR-19 Enter로 보내고 Shift+Enter로 줄을 바꾼다', async ({ page }) => {
    await input(page).fill(VAGUE);
    await input(page).press('Shift+Enter');
    await expect(input(page)).toHaveValue(`${VAGUE}\n`);

    for (const composing of [{ isComposing: true }, { keyCode: 229 }]) {
        await input(page).dispatchEvent('keydown', { key: 'Enter', ...composing });
    }
    await expect(input(page)).toHaveValue(`${VAGUE}\n`);
    await expect(page.getByRole('log')).toHaveText('');

    await input(page).press('Enter');
    await expect(input(page)).toHaveValue('');
    await expect(page.getByText(VAGUE_REPLY)).toBeVisible();
});

test('LEARN-AUTHOR-25 정해 둔 요청에만 답할 때 채팅에서 알린다', async ({ page }) => {
    await page.getByText('예시 요청', { exact: true }).click();
    await expect(
        page.getByText('AI 모델을 연결하지 않아 아래 요청에만 답합니다', { exact: false })
    ).toBeVisible();

    await page.getByRole('button', { name: ADD }).click();
    await expect(input(page)).toHaveValue(ADD);
    await expect(input(page)).toBeFocused();
    await expect(page.getByRole('log')).toHaveText('');
});
