import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests/e2e',
    use: { browserName: 'chromium' },
    // 미리 빌드한 앱을 실행한다. `pnpm e2e`가 빌드까지 처리한다.
    webServer: [
        { command: 'pnpm --filter @learning/studio start', url: 'http://127.0.0.1:4310/' },
        { command: 'pnpm --filter @learning/learn start', url: 'http://127.0.0.1:4311/' },
    ],
});
