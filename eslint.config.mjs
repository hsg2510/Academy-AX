import { defineConfig } from 'eslint/config';
import { includeIgnoreFile } from '@eslint/config-helpers';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import eslintConfigPrettier from 'eslint-config-prettier';
import pluginVue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import maxLinesPerClass from './scripts/eslint/max-lines-per-class.mjs';

const TEST_FILE_GLOBS = [
    '**/__tests__/**/*.{ts,tsx,mts,cts}',
    '**/*.test.{ts,tsx,mts,cts}',
    '**/*.spec.{ts,tsx,mts,cts}',
];

const RESTRICTED_SYNTAX = [
    {
        selector: 'TSAsExpression > TSAsExpression',
        message:
            'Double assertion (as unknown as T) is forbidden. Use proper generic typing instead.',
    },
    {
        selector: 'TSEnumDeclaration',
        message:
            'Do not use TypeScript enums. Use plain objects with "as const" or union types instead.',
    },
];

/** 패키지가 참조할 수 있는 외부 모듈. 여기에 없는 모듈과 비공개 하위 경로는 거부한다. */
const PACKAGE_IMPORTS = {
    contract: ['zod', 'zod/locales'],
    runtime: ['@learning/contract'],
    'components-basic': ['@learning/contract', 'zod'],
    'components-math': ['@learning/contract', 'zod'],
};

const packageBoundaries = Object.entries(PACKAGE_IMPORTS).map(([name, allowed]) => ({
    files: [`packages/${name}/src/**/*.ts`],
    rules: {
        'no-restricted-imports': [
            'error',
            {
                patterns: [
                    {
                        regex: String.raw`^(?!\./(?!.*\.\.)|(?:${allowed.join('|')})$)`,
                        message: `${name}이(가) 참조할 수 있는 모듈은 ${allowed.join(', ')}입니다.`,
                    },
                ],
            },
        ],
        'no-restricted-syntax': [
            'error',
            ...RESTRICTED_SYNTAX,
            {
                selector: 'ImportExpression, TSImportType',
                message: '패키지 경계를 검사할 수 있도록 파일 위쪽의 import 선언을 사용하세요.',
            },
        ],
    },
}));

export default defineConfig(
    includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url)), {
        gitignoreResolution: true,
    }),
    {
        ignores: [
            '**/dist/**',
            '**/node_modules/**',
            '**/.worktrees/**',
            '**/.claude/worktrees/**',
            '**/worktrees/**',
            '.stryker-tmp/**',
            'ref_code/**',
            '.agents/skills/**/scripts/**',
            '.claude/skills/**/scripts/**',
        ],
    },
    tseslint.configs.strictTypeChecked,
    tseslint.configs.stylisticTypeChecked,

    eslintPluginUnicorn.configs.recommended,

    ...pluginVue.configs['flat/recommended'],

    {
        files: ['**/*.{js,mjs,cjs,jsx,ts,tsx,mts,cts,vue}'],
        plugins: { rozi: { rules: { 'max-lines-per-class': maxLinesPerClass } } },
        rules: {
            'rozi/max-lines-per-class': [
                'error',
                { max: 500, skipComments: true, skipBlankLines: false },
            ],
        },
    },

    {
        files: ['**/*.vue'],
        languageOptions: {
            parser: vueParser,
            parserOptions: {
                parser: tseslint.parser,
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
                extraFileExtensions: ['.vue'],
            },
        },
    },

    {
        files: ['**/*.{ts,tsx,mts,cts,vue}'],
        languageOptions: {
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/no-floating-promises': 'error',
            '@typescript-eslint/no-misused-promises': 'error',

            '@typescript-eslint/strict-boolean-expressions': 'error',

            '@typescript-eslint/switch-exhaustiveness-check': 'error',

            '@typescript-eslint/prefer-readonly': 'error',

            '@typescript-eslint/explicit-module-boundary-types': 'error',

            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                },
            ],
            '@typescript-eslint/consistent-type-assertions': 'error',
            '@typescript-eslint/no-inferrable-types': 'error',

            'unicorn/prevent-abbreviations': 'off',
            'unicorn/no-null': 'off',

            'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX],
            '@typescript-eslint/no-restricted-types': [
                'error',
                {
                    types: {
                        Function: {
                            message:
                                'Avoid using the `Function` type. Prefer a specific function type, like `() => void`.',
                        },
                        Object: {
                            message:
                                'Avoid using the `Object` type. Did you mean `object` or `Record<string, unknown>`?',
                        },
                        '{}': {
                            message: 'Avoid using `{}`. Did you mean `Record<string, unknown>`?',
                        },
                    },
                },
            ],
        },
    },
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        ignores: [...TEST_FILE_GLOBS, '**/testing/**', '**/temp/**'],
        rules: {
            complexity: ['error', { max: 15 }],
            'max-depth': ['error', 4],
            'max-lines-per-function': [
                'error',
                { max: 30, skipBlankLines: true, skipComments: true },
            ],
            'max-params': ['error', 5],
        },
    },
    {
        files: TEST_FILE_GLOBS,
        rules: {
            '@typescript-eslint/no-non-null-assertion': 'off',
            'no-restricted-syntax': 'off',
            'unicorn/prefer-global-this': 'off',
            complexity: ['error', { max: 23 }],
            'max-depth': ['error', 5],
            'max-lines-per-function': 'off',
            'max-params': ['error', 6],
        },
    },
    {
        files: ['**/*.vue'],
        rules: {
            'unicorn/filename-case': 'off',
        },
    },
    {
        files: ['**/*.{js,jsx,mjs,cjs}'],
        extends: [tseslint.configs.disableTypeChecked],
    },
    ...packageBoundaries,
    eslintConfigPrettier
);
