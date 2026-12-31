/**
 * ESLint 扁平配置：覆盖 React 应用、共享包与测试目录的统一检查规则。
 * 复用约定：路径别名以根目录 tsconfig.base.json 为唯一来源，import 分组按 builtin → external → internal → sibling → index → type 排列，
 * 组内字母升序、组间不留空行；缩进 4 空格、单引号、无分号由 .prettierrc.json 统一，ESLint 只校验语义与安全问题。
 * 关键约束：全局禁用 inline 配置，不得用 eslint-disable 规避规则；react-refresh 只对 apps 应用代码生效，
 * packages 是组件库不适用该约束；依赖目录、构建产物与 shadcn CLI 托管的组件目录整体忽略，避免生成物被反复改写。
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
        ignores: ['node_modules/**', '**/dist/**', '**/dist-*/**', '.cloudbase/**', '.cloudbaseone/**'],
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
            // ── 代码风格 ──
            indent: ['error', 4],
            quotes: ['error', 'single'],
            semi: ['error', 'never'],
            'no-tabs': 'error',
            // ── 安全规则（核心 JS 内置规则） ──
            'no-eval': 'error',
            'no-implied-eval': 'error',
            'no-new-func': 'error',
            'no-script-url': 'error',
            /**
             * TypeScript 命名规范
             * - 默认规则：未命中其他 selector 的 unused 标识符允许下划线占位前缀（camelCase / PascalCase）
             * - 变量允许 camelCase、PascalCase（React 组件）和 UPPER_CASE
             * - 布尔变量必须包含 is/has/can 等前缀（unused 的布尔变量豁免该约束）
             * - 类型（类、接口、类型别名、枚举）必须使用 PascalCase
             * - 接口禁止使用 "I" 前缀
             * - 枚举成员使用 UPPER_CASE
             * - 函数（包括箭头函数）使用 camelCase
             * - 类成员允许 camelCase / PascalCase / snake_case / UPPER_CASE；
             *   下划线前缀与数字开头（HTTP 状态码分桶等）不参与格式校验，故用 filter 排除
             * - 对象字面量属性允许任意格式（因为可能引用外部 API）
             * - 对象字面量方法常见的「域:命令名」写法与类型属性的「a:b」命名按模式放行
             */
            '@typescript-eslint/naming-convention': [
                'error',
                {
                    selector: 'default',
                    modifiers: ['unused'],
                    format: ['camelCase', 'PascalCase'],
                    prefix: ['_'],
                },
                {
                    selector: 'variable',
                    format: ['camelCase', 'PascalCase', 'UPPER_CASE'],
                    types: ['boolean'],
                    modifiers: ['unused'],
                },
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
                    selector: 'memberLike',
                    format: ['camelCase', 'PascalCase', 'snake_case', 'UPPER_CASE'],
                    filter: {
                        regex: '^[_0-9]',
                        match: false,
                    },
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
                {
                    // 命令注册名（如 content:update）按惯例用冒号分段，属对外契约而非代码内部命名
                    selector: 'objectLiteralMethod',
                    format: null,
                    filter: {
                        regex: '^[a-z][a-z0-9-]*(:[a-z][a-z0-9-]*)+$',
                        match: true,
                    },
                },
                {
                    selector: 'typeProperty',
                    format: null,
                    filter: {
                        regex: '^[a-z][a-z0-9_]*(:[a-z][a-z0-9_.-]*)+$',
                        match: true,
                    },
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
            // ── eslint-plugin-import-x 规则 ──
            'import-x/first': 'error',
            'import-x/no-duplicates': 'error',
            'import-x/newline-after-import': 'error',
            'import-x/order': [
                'error',
                {
                    groups: [
                        'builtin', // 1. 核心库 (node 内置)
                        'external', // 2. 第三方依赖 (npm 包)
                        'internal', // 3. 绝对路径导入 (@apps/**, @components/**)
                        'sibling', // 4. 同级相对路径 (./)
                        'index', // 5. 索引文件
                        'type', // 6. 类型导入
                    ],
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
                            pattern: '@packages/**',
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
        // 仅应用入口受 Fast Refresh 约束；packages 下是组件库，允许组件与配套常量同文件导出
        files: ['apps/**/*.{ts,tsx}'],
        plugins: {
            'react-refresh': reactRefresh,
        },
        rules: {
            'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
        },
    },
    {
        // 声明文件中的类型属性可能直接映射外部接口或生成产物（含冒号、连字符），放宽命名约束
        files: ['**/*.d.ts'],
        rules: {
            '@typescript-eslint/naming-convention': [
                'error',
                {
                    selector: 'typeProperty',
                    format: null,
                },
            ],
        },
    },
    prettier,
)
