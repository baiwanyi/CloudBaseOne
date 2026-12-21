import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@apps\/(.*)$/, replacement: resolve(rootDir, 'apps/src/$1') },
            { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
            // js-sdk 的 Node 入口会拉起 tus / graceful-fs 依赖链，在测试进程内冲突；用云函数框架仓自带的桩替换
            { find: /^@cloudbase\/js-sdk$/, replacement: resolve(rootDir, '../cloudfunctionone/__tests__/stubs/js-sdk.ts') },
            { find: /^cloudfunctionone\/runtime\/(.*)$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/runtime/src/$1') },
            { find: /^cloudfunctionone\/device-auth\/(.*)$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/device-auth/src/$1') },
            { find: /^cloudfunctionone\/sdk$/, replacement: resolve(rootDir, '../cloudfunctionone/sdk/index.ts') },
            { find: /^cloudfunctionone\/sdk\/pg$/, replacement: resolve(rootDir, '../cloudfunctionone/sdk/modules/pg/index.ts') },
            { find: /^cloudfunctionone\/config$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/cli/src/config.ts') },
        ],
    },
    test: {
        environment: 'node',
        // 只扫描本仓源码目录；cloudbaseone 经 workspace 软链纳入，但它有自己的 vitest 配置与 setup-env，
        // 不能用本仓链路执行，故不走 '**/*.test.ts' 的全局扫描
        include: [
            'apps/**/*.test.ts',
            'packages/**/*.test.ts',
            'cloudfunctions/**/*.test.ts',
            'extensions/**/*.test.ts',
            'scripts/**/*.test.ts',
        ],
        exclude: ['**/node_modules/**', 'node_modules/**', 'dist/**'],
    },
})
