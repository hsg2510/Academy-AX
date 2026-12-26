import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test('TEAM-BRAIN-11 토큰 저장은 일회용이며 다시 표시하지 않는다', async ({ page }) => {
    const home = mkdtempSync(path.join(tmpdir(), 'ax-'));
    const child = spawn('python3', ['-B', '-m', 'team', 'setup'], {
        env: { ...process.env, HOME: home },
    });
    try {
        const start: unknown[] = await Promise.race([
            once(child.stdout, 'data'),
            once(child, 'exit'),
        ]);
        if (!Buffer.isBuffer(start[0])) throw new Error('설정 서버 실행 실패');
        await page.goto(start[0].toString().trim());
        for (const key of [
            'SECRETARY_APP',
            'SECRETARY_BOT',
            'PRODUCT_BOT',
            'UX_BOT',
            'ENGINEERING_BOT',
            'RESEARCH_BOT',
        ]) {
            await page
                .getByLabel('AX_' + key)
                .fill((key.endsWith('APP') ? 'xapp-' : 'xoxb-') + key.replaceAll('_', ''));
        }
        await page.getByRole('button', { name: '이 Mac에 저장' }).click();
        await expect(page.getByText('저장했습니다.')).toBeVisible();
        await expect(page.locator('body')).not.toContainText('xoxb-');
        const file = path.join(home, '.local/share/academy-ax/slack.json');
        expect(statSync(file).mode & 0o777).toBe(0o600);
        expect(readFileSync(file, 'utf8')).toContain('xoxb-UXBOT');
    } finally {
        child.kill();
        rmSync(home, { force: true, recursive: true });
    }
});
