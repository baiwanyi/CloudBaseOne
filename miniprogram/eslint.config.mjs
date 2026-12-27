/**
 * 小程序原生 JS 独立 ESLint 配置：继承根层缩进、单引号与无分号风格，仅覆盖 wx 全局环境。
 * 复用约定：Prettier 沿用根 .prettierrc.json，不维护第二份格式化配置。
 * 关键约束：构建产物与本地构建期配置不参与检查；不得使用 eslint-disable 规避规则。
 */
import js from '@eslint/js'
import globals from 'globals'
import prettier from 'eslint-config-prettier'

export default [
    { ignores: ['**/miniprogram_npm/**', '**/node_modules/**', '**/config.js'] },
    js.configs.recommended,
    {
        files: ['**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                wx: 'readonly',
                App: 'readonly',
                Page: 'readonly',
                Component: 'readonly',
                Behavior: 'readonly',
                getApp: 'readonly',
                getCurrentPages: 'readonly',
            },
        },
        rules: {
            indent: ['error', 4],
            quotes: ['error', 'single'],
            semi: ['error', 'never'],
            'no-tabs': 'error',
            'no-unused-vars': ['error', { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' }],
        },
    },
    prettier,
]
