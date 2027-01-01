import { defineConfig } from 'eslint/config';
import { includeIgnoreFile } from '@eslint/config-helpers';
import { fileURLToPath } from 'node:url';
import tseslint from 'typescript-eslint';
import eslintPluginUnicorn from 'eslint-plugin-unicorn';
import eslintConfigPrettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import pluginVue from 'eslint-plugin-vue';
import vueParser from 'vue-eslint-parser';
import boundary from './scripts/eslint/boundary.mjs';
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

const REACT_FILES = ['**/*.tsx', 'packages/renderer-react/src/**/*.ts'];

/** 폴더가 참조할 수 있는 외부 모듈. 여기에 없는 모듈과 비공개 하위 경로는 거부한다. */
const VIEW_IMPORTS = ['@learning/renderer-react', 'react', 'zod'];
const PACKAGE_IMPORTS = {
    'contract/src': ['zod', 'zod/locales'],
    'runtime/src': ['@learning/contract'],
    'components-basic/src': ['@learning/contract', 'zod'],
    'components-math/src': ['@learning/contract', 'zod'],
    'renderer-react/src': ['@learning/contract', '@learning/runtime', 'react', 'zod'],
    'authoring/src': ['@learning/contract', '@learning/runtime', 'zod'],
    'llm-adapters/src': [
        '@learning/authoring',
        'zod',
        'node:child_process',
        'node:fs/promises',
        'node:os',
        'node:path',
    ],
    'answer-http/src': ['@learning/contract', '@learning/runtime', 'zod'],
    // 화면은 바로 위 폴더의 컴포넌트 정의도 참조한다. 뒤의 규칙이 앞의 규칙을 대체한다.
    'components-basic/src/react': VIEW_IMPORTS,
    'components-math/src/react': VIEW_IMPORTS,
};

/** 파일 위쪽의 import 선언만 허용해 참조 검사를 우회하지 못하게 한다. */
const STATIC_IMPORTS = {
    selector: 'ImportExpression, TSImportType',
    message: '패키지 경계를 검사할 수 있도록 파일 위쪽의 import 선언을 사용하세요.',
};

function restrictImports(regex, message) {
    return ['error', { patterns: [{ regex, message }] }];
}

const CORE = new Set([
    'contract/src',
    'runtime/src',
    'authoring/src',
    'components-basic/src',
    'components-math/src',
]);
const CORE_SYNTAX = [
    {
        selector:
            'TSInterfaceDeclaration[id.name=/Port$/] > TSInterfaceBody > TSMethodSignature, TSInterfaceDeclaration[id.name=/Port$/] > TSInterfaceBody > TSPropertySignature[readonly!=true][typeAnnotation.typeAnnotation.type="TSFunctionType"]',
        message: '포트에는 입력 범위를 검사할 수 있는 readonly 함수 속성을 사용하세요.',
    },
    {
        selector:
            'CallExpression[callee.name="Date"], NewExpression[callee.name="Date"][arguments.length=0]',
        message: '현재 시각은 주입한 시계를 사용하세요.',
    },
];

const packageBoundaries = Object.entries(PACKAGE_IMPORTS).map(([folder, allowed]) => {
    const isView = folder.endsWith('/react');
    // 정의에서 화면을 참조하면 엔진만 쓰는 프로젝트에도 React가 필요해진다.
    const local = isView ? String.raw`\.\.?/(?!.*\.\.)` : String.raw`\./(?!react/|.*\.\.)`;
    return {
        files: [`packages/${folder}/**/*.{ts,tsx,mts,cts}`],
        rules: {
            'no-restricted-imports': restrictImports(
                `^(?!${local}|(?:${allowed.join('|')})$)`,
                `${folder}이(가) 참조할 수 있는 모듈은 ${allowed.join(', ')}입니다.`
            ),
            'no-restricted-syntax': [
                'error',
                ...RESTRICTED_SYNTAX,
                STATIC_IMPORTS,
                ...(CORE.has(folder) ? CORE_SYNTAX : []),
            ],
        },
    };
});

const appBoundaries = {
    files: ['apps/**/*.{ts,tsx,mts,cts}'],
    rules: {
        'no-restricted-imports': restrictImports(
            String.raw`^(?:\.\./)+(?:packages|apps)/|^@learning/(?:[^/]+/(?:src|dist)|studio|learn)(?:/|$)`,
            '앱은 패키지의 공개 진입점만 참조하고 다른 앱은 참조하지 않습니다.'
        ),
        'no-restricted-syntax': ['error', ...RESTRICTED_SYNTAX, STATIC_IMPORTS],
    },
};

export default defineConfig(
    includeIgnoreFile(fileURLToPath(new URL('.gitignore', import.meta.url)), {
        gitignoreResolution: true,
    }),
    {
        ignores: [
            '**/dist/**',
            '**/.next/**',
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
        files: ['packages/*/src/**/*.{ts,tsx,mts,cts}', 'apps/**/*.{ts,tsx,mts,cts}'],
        ignores: [
            ...TEST_FILE_GLOBS,
            '**/tests/**',
            '**/testing/**',
            '**/temp/**',
            '**/*.d.{ts,mts,cts}',
        ],
        rules: {
            complexity: ['error', 10],
            'max-depth': ['error', 3],
            'max-statements': ['error', 12],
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
    { files: REACT_FILES, ...reactHooks.configs.flat.recommended },
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        rules: {
            'no-debugger': 'error',
            'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
            'no-unreachable-loop': 'error',
            'no-promise-executor-return': 'error',
            'no-constant-binary-expression': 'error',
            'no-template-curly-in-string': 'error',
            'no-self-compare': 'error',
            '@typescript-eslint/no-import-type-side-effects': 'error',
            '@typescript-eslint/consistent-type-imports': 'error',
            '@typescript-eslint/consistent-type-exports': 'error',
        },
    },
    {
        files: ['packages/*/src/**/*.{ts,tsx,mts,cts}', 'apps/**/*.{ts,tsx,mts,cts}'],
        ignores: [...TEST_FILE_GLOBS, '**/tests/**'],
        rules: {
            '@typescript-eslint/no-unsafe-type-assertion': 'error',
            '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
        },
    },
    {
        files: [
            'apps/*/**/*.{ts,tsx,mts,cts}',
            'packages/components-{basic,math}/src/**/*.{ts,tsx,mts,cts}',
        ],
        ignores: ['packages/*/src/react/**'],
        plugins: { academy: { rules: { boundary } } },
        rules: { 'academy/boundary': 'error' },
    },
    {
        files: [...CORE].map((folder) => 'packages/' + folder + '/**/*.{ts,tsx,mts,cts}'),
        ignores: ['packages/*/src/react/**'],
        rules: {
            'no-restricted-globals': [
                'error',
                { globals: ['fetch', 'process'], checkGlobalObject: true },
            ],
            'no-restricted-properties': [
                'error',
                { object: 'Math', property: 'random' },
                { object: 'Date', property: 'now' },
            ],
        },
    },
    {
        files: TEST_FILE_GLOBS,
        rules: {
            'no-restricted-properties': [
                'error',
                ...['test', 'describe', 'it'].map((object) => ({ object, property: 'only' })),
            ],
        },
    },
    ...packageBoundaries,
    appBoundaries,
    eslintConfigPrettier
);
