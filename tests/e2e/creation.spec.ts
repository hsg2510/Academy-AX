import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

const STUDIO = 'http://127.0.0.1:4310/';
const NEW = `${STUDIO}new`;
const CREATE = '지수함수의 밑을 바꿔 그래프를 관찰하는 객관식 문제를 만들어줘';
const EXTEND = '범위를 1.2~5로 바꾸고 x가 음수인 문제를 하나 더 추가해줘';
const REMOVE = '첫 번째 문제를 삭제해줘';
const EMPTY = '채팅에 만들 수업을 적으면 여기에서 미리 볼 수 있습니다';

const input = (page: Page, name: string): Locator => page.getByRole('textbox', { name });
const created = (page: Page): Locator => page.getByRole('region', { name: '새 수업 제안' });
const changes = (page: Page): Locator => page.getByRole('region', { name: '변경 제안' });
const slider = (page: Page): Locator => page.getByRole('slider', { name: '밑' });
const newLesson = (page: Page): Locator => page.getByRole('link', { name: '새 수업' });

const examples = (page: Page): Locator => page.getByText('예시 요청', { exact: true });

/** 미리보기에 보이는 객관식 문제 */
function questions(page: Page): Locator {
    return page.getByRole('group', { name: /에서 밑이 커지면 함수값은\?$/u });
}

/** ‘관찰값’ 표에서 해당 x의 y */
function observed(page: Page, x: number): Locator {
    return page
        .getByRole('table', { name: '관찰값' })
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: String(x), exact: true }) })
        .getByRole('cell');
}

async function openCreated(page: Page): Promise<void> {
    await page.goto(NEW);
    await input(page, '만들 수업').fill(CREATE);
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(created(page)).toBeVisible();
}

test('LEARN-CREATE-01 만들 수업을 적으면 새 수업의 내용과 미리보기를 보여 준다', async ({
    page,
}) => {
    await page.goto(NEW);
    await expect(page.getByText(EMPTY)).toBeVisible();
    await expect(page.getByText('만들 수업을 적으면 내용을 먼저 보여 드립니다')).toBeVisible();
    await expect(newLesson(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: '새로 시작' })).toHaveCount(0);
    await examples(page).click();
    await expect(page.getByRole('button', { name: CREATE })).toBeVisible();

    await openCreated(page);
    await expect(created(page).getByRole('heading', { level: 3 })).toHaveText([
        '수업 정보 추가',
        '변수 base 추가',
        '안내문 intro 추가',
        '함수 그래프 plot 추가',
        '슬라이더 control 추가',
        '객관식 문제 q1 추가',
    ]);
    const question = created(page).getByRole('listitem').filter({ hasText: '객관식 문제 q1' });
    await expect(question.locator('dl > div').filter({ hasText: '정답' })).toContainText(
        '증가한다'
    );
    await expect(question.getByRole('term').filter({ hasText: '힌트' })).not.toHaveCount(0);
    await expect(created(page).getByText('그대로인 항목')).toHaveCount(0);
    await expect(page.getByText(EMPTY)).toHaveCount(0);
    await expect(questions(page)).toHaveCount(1);
    await expect(slider(page)).toHaveValue('2');
});

test('LEARN-CREATE-03 적용한 새 수업을 이어서 고친다', async ({ page }) => {
    await openCreated(page);
    await page.getByRole('button', { name: '적용' }).click();
    await expect(created(page)).toHaveCount(0);
    await examples(page).click();
    await expect(page.getByRole('button', { name: EXTEND })).toBeVisible();
    await input(page, '고칠 내용').fill(EXTEND);
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(changes(page).getByRole('heading', { level: 3 })).toHaveText([
        '변수 base 변경',
        '객관식 문제 q2 추가',
    ]);
    await expect(changes(page).getByText('그대로인 항목')).toContainText('객관식 문제 q1');
    await expect(questions(page)).toHaveCount(2);
    await expect(slider(page)).toHaveAttribute('min', '1.2');
    await expect(slider(page)).toHaveAttribute('max', '5');
});

test('LEARN-CREATE-04 새 수업의 미리보기에서 밑을 바꾸고 답을 채점한다', async ({ page }) => {
    await openCreated(page);
    await expect(observed(page, 2)).toHaveText('4');
    await expect(observed(page, -1)).toHaveText('0.5');
    await slider(page).fill('3');
    await expect(observed(page, 2)).toHaveText('9');
    await expect(observed(page, -1)).toHaveText('약 0.333');

    await questions(page).getByRole('radio', { name: '증가한다' }).check();
    await questions(page).getByRole('button', { name: '답 제출' }).click();
    await expect(questions(page).getByRole('status')).toHaveText('정답입니다');
});

test('LEARN-CREATE-05 새 수업 제안을 버리면 빈 화면으로 돌아간다', async ({ page }) => {
    await openCreated(page);
    await page.getByRole('button', { name: '버리기' }).click();
    await expect(created(page)).toHaveCount(0);
    await expect(page.getByText('제안을 버렸습니다')).toBeVisible();
    await expect(page.getByText(EMPTY)).toBeVisible();
    await expect(input(page, '만들 수업')).toBeFocused();
});

test('LEARN-CREATE-08 무엇을 만들지 알 수 없으면 되묻는다', async ({ page }) => {
    await page.goto(NEW);
    await input(page, '만들 수업').fill('수업 하나 만들어줘');
    await input(page, '만들 수업').press('Enter');
    await expect(page.getByText('어떤 내용의 수업을 만들까요?')).toBeVisible();
    await expect(created(page)).toHaveCount(0);
    await expect(page.getByText(EMPTY)).toBeVisible();
});

test('LEARN-CREATE-11 고치지 않은 수업에서는 바로 새 수업 화면이 열린다', async ({ page }) => {
    await page.goto(STUDIO);
    page.on('dialog', () => {
        throw new Error('확인 창이 열렸습니다.');
    });
    await newLesson(page).click();
    await expect(page).toHaveURL(NEW);
    await expect(page.getByText(EMPTY)).toBeVisible();
});

test('LEARN-CREATE-11 사라질 내용이 있으면 새 수업을 열기 전에 묻는다', async ({ page }) => {
    await page.goto(STUDIO);
    await input(page, '고칠 내용').fill(REMOVE);
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(changes(page)).toBeVisible();

    page.once('dialog', (dialog) => dialog.dismiss());
    await newLesson(page).click();
    await expect(changes(page)).toBeVisible();

    await page.getByRole('button', { name: '적용' }).click();
    page.once('dialog', (dialog) => dialog.dismiss());
    await newLesson(page).click();
    await expect(page).toHaveURL(STUDIO);
    await expect(questions(page)).toHaveCount(1);

    page.once('dialog', (dialog) => dialog.accept());
    await newLesson(page).click();
    await expect(page).toHaveURL(NEW);
    await expect(page.getByText(EMPTY)).toBeVisible();
});

test('LEARN-CREATE-11 새 탭에서 열면 지금 화면이 남으므로 묻지 않는다', async ({
    page,
    context,
}) => {
    await page.goto(STUDIO);
    await input(page, '고칠 내용').fill(REMOVE);
    await page.getByRole('button', { name: '보내기' }).click();
    await page.getByRole('button', { name: '적용' }).click();
    await expect(questions(page)).toHaveCount(1);

    const dialogs: string[] = [];
    page.on('dialog', (dialog) => {
        dialogs.push(dialog.message());
        void dialog.accept();
    });
    const opening = context.waitForEvent('page');
    await newLesson(page).click({ modifiers: ['ControlOrMeta'] });
    const opened = await opening;
    await expect(opened.getByText(EMPTY)).toBeVisible();
    expect(dialogs).toEqual([]);
    await expect(questions(page)).toHaveCount(1);
});

test('LEARN-CREATE-13 너비 360에서 새 수업 제안을 받아도 가로로 넘치지 않는다', async ({
    page,
}) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openCreated(page);
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
});
