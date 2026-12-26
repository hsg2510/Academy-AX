import { expect, test } from '@playwright/test';

test('격리된 Chromium에서 입력과 클릭이 동작한다', async ({ page }) => {
    await page.setContent('<label><input type="checkbox">확인</label>');
    const checkbox = page.getByRole('checkbox', { name: '확인' });
    await checkbox.click();
    await expect(checkbox).toBeChecked();
});
