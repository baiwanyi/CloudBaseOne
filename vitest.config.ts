import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@apps\/(.*)$/, replacement: resolve(rootDir, 'apps/src/$1') },
            { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
            // js-sdk 的 Node 入口会拉起 tus / graceful-fs 依赖链，在测试进程内冲突；用云函数框架自带的桩替换
            { find: /^@cloudbase\/js-sdk$/, replacement: resolve(rootDir, '../cloudbaseone/__tests__/stubs/js-sdk.ts') },
            { find: /^cloudbaseone\/runtime\/(.*)$/, replacement: resolve(rootDir, '../cloudbaseone/packages/runtime/src/$1') },
            { find: /^cloudbaseone\/device-auth\/(.*)$/, replacement: resolve(rootDir, '../cloudbaseone/packages/device-auth/src/$1') },
            { find: /^cloudbaseone\/sdk$/, replacement: resolve(rootDir, '../cloudbaseone/sdk/index.ts') },
            { find: /^cloudbaseone\/sdk\/pg$/, replacement: resolve(rootDir, '../cloudbaseone/sdk/modules/pg/index.ts') },
            { find: /^cloudbaseone\/config$/, replacement: resolve(rootDir, '../cloudbaseone/packages/cli/src/config.ts') },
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
            'config/**/*.test.ts',
            'extensions/**/*.test.ts',
            'scripts/**/*.test.ts',
        ],
        exclude: ['**/node_modules/**', 'node_modules/**', 'dist/**'],
    },
})
