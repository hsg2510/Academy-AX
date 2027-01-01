import { defineConfig } from 'vitest/config';

// 빌드하지 않은 워크스페이스 패키지의 소스를 직접 테스트한다.
// Vitest는 이 조건을 Node에도 넘긴다. import를 넣으면 require로 부른 라이브러리까지 ESM으로 바뀌어
// jsdom이 동작하지 않는다.
const conditions = ['@learning/source'];

export default defineConfig({
    resolve: { conditions },
    ssr: { resolve: { conditions } },
    test: {
        allowOnly: false,
        include: ['**/*.test.{ts,tsx}'],
        exclude: ['.ade/**', '**/dist/**', '**/.next/**', '**/node_modules/**'],
        testTimeout: 30_000,
    },
});
