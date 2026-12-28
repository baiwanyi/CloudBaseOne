/**
 * ESLint 扁平配置（业务项目）：覆盖基座、业务模块、云函数与测试目录的统一检查规则。
 * 复用约定：路径别名以根 tsconfig.base.json 为唯一来源，import 分组按 builtin → external → internal → sibling → index → type 排列，
 * 组内字母升序、组间不留空行；缩进 4 空格、单引号、无分号由 .prettierrc.json 统一，ESLint 只校验语义与安全问题。
 * 关键约束：全局禁用 inline 配置，不得用 eslint-disable 规避规则；react-refresh 只对基座 apps 应用代码生效；
 * 依赖目录、构建产物与 shadcn CLI 托管的组件目录整体忽略，避免生成物被反复改写。
 */
import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import importX from 'eslint-plugin-import-x'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
    {
        ignores: [
            'node_modules/**',
            '**/node_modules/**',
            '**/dist/**',
            '**/dist-*/**',
            '.cloudbase/**',
            'cloudbaseone/packages/shadcn/**',
            'cloudbaseone/apps/src/pages/Sites/website/**',
            'miniprogram/**',
            '.cloudbaseone/**',
        ],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        files: ['**/*.{ts,tsx,mts,cts}'],
        languageOptions: {
            parserOptions: {
                project: true,
                tsconfigRootDir: import.meta.dirname,
            },
        },
    },
    {
        files: ['**/*.{ts,tsx,mts,cts,mjs}'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...globals.node,
            },
        },
        plugins: {
            'import-x': importX,
        },
        settings: {
            'import-x/resolver': {
                typescript: {
                    project: './tsconfig.base.json',
                },
            },
        },
        rules: {
            indent: ['error', 4],
            quotes: ['error', 'single'],
            semi: ['error', 'never'],
            'no-tabs': 'error',
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            'no-script-url': 'error',
            '@typescript-eslint/naming-convention': [
                'error',
                {
                    selector: 'variable',
                    types: ['boolean'],
                    format: ['camelCase', 'PascalCase'],
                    prefix: ['is', 'should', 'has', 'can', 'did', 'will'],
                },
                {
                    selector: 'variable',
                    format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
                },
                {
                    selector: 'function',
                    format: ['camelCase', 'PascalCase'],
                },
                {
                    selector: 'typeLike',
                    format: ['PascalCase'],
                },
                {
                    selector: 'interface',
                    format: ['PascalCase'],
                    custom: {
                        regex: '^I[A-Z]',
                        match: false,
                    },
                },
                {
                    selector: 'enumMember',
                    format: ['UPPER_CASE'],
                },
                {
                    selector: 'objectLiteralProperty',
                    format: null,
                },
            ],
            '@typescript-eslint/no-unused-vars': [
                'error',
                {
                    argsIgnorePattern: '^_',
                    varsIgnorePattern: '^_',
                    caughtErrorsIgnorePattern: '^_',
                    destructuredArrayIgnorePattern: '^_',
                    ignoreRestSiblings: true,
                },
            ],
            'import-x/first': 'error',
            'import-x/no-duplicates': 'error',
            'import-x/newline-after-import': 'error',
            'import-x/order': [
                'error',
                {
                    groups: ['builtin', 'external', 'internal', 'sibling', 'index', 'type'],
                    pathGroups: [
                        {
                            pattern: '@apps/**',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@components/**',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@modules/**',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@packages/**',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@business-credit',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@business-permission',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@business-scene-customer',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@business-terminal-session',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@project-config',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@shared-types',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '@shared-types/**',
                            group: 'internal',
                            position: 'before',
                        },
                        {
                            pattern: '*.{css,scss,sass,less}',
                            patternOptions: { matchBase: true },
                            group: 'unknown',
                            position: 'after',
                        },
                    ],
                    pathGroupsExcludedImportTypes: ['builtin'],
                    'newlines-between': 'never',
                    alphabetize: {
                        order: 'asc',
                        caseInsensitive: true,
                    },
                    distinctGroup: false,
                },
            ],
        },
        linterOptions: {
            noInlineConfig: true,
        },
    },
    {
        files: ['**/*.{ts,tsx}'],
        plugins: {
            'react-hooks': reactHooks,
        },
        rules: {
            ...reactHooks.configs.flat.recommended.rules,
            // React Compiler 未启用，下列规则在本项目属误报来源
            'react-hooks/preserve-manual-memoization': 'off',
            'react-hooks/incompatible-library': 'off',
        },
    },
    {
        // 仅基座应用入口受 Fast Refresh 约束；组件库允许组件与配套常量同文件导出
        files: ['cloudbaseone/apps/**/*.{ts,tsx}'],
        plugins: {
            'react-refresh': reactRefresh,
        },
        rules: {
            'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
        },
    },
    prettier,
)
