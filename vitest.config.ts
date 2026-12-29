import { defineConfig } from 'vitest/config';
export default defineConfig({
    // 빌드하지 않은 워크스페이스 패키지의 소스를 직접 테스트한다.
    ssr: { resolve: { conditions: ['@learning/source', 'module', 'node', 'import', 'default'] } },
    test: {
        include: ['**/*.test.ts'],
        exclude: ['.ade/**', '**/dist/**', '**/node_modules/**'],
        testTimeout: 30_000,
    },
});
