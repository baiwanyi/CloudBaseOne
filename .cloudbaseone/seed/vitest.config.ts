import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@apps\/(.*)$/, replacement: resolve(rootDir, 'cloudbaseone/apps/src/$1') },
            { find: /^@components\/(.*)$/, replacement: resolve(rootDir, 'cloudbaseone/packages/shadcn/$1') },
            { find: /^@modules\/(.*)$/, replacement: resolve(rootDir, 'modules/$1') },
            { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'cloudbaseone/packages/$1') },
            { find: /^@project-config$/, replacement: resolve(rootDir, 'cloudbaseone.config.ts') },
            // js-sdk 的 Node 入口会拉起 tus / graceful-fs 依赖链，在测试进程内冲突；用云函数框架仓自带的桩替换
            { find: /^@cloudbase\/js-sdk$/, replacement: resolve(rootDir, '../cloudfunctionone/__tests__/stubs/js-sdk.ts') },
            { find: /^cloudfunctionone\/admin-api$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/admin-api/src/index.ts') },
            { find: /^cloudfunctionone\/runtime\/(.*)$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/runtime/src/$1') },
            { find: /^cloudfunctionone\/device-auth\/(.*)$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/device-auth/src/$1') },
            { find: /^cloudsdkone$/, replacement: resolve(rootDir, '../cloudsdkone/index.ts') },
            { find: /^cloudfunctionone\/config$/, replacement: resolve(rootDir, '../cloudfunctionone/packages/cli/src/config.ts') },
        ],
    },
    test: {
        environment: 'node',
        include: ['__tests__/**/*.test.ts'],
        exclude: ['**/node_modules/**', 'node_modules/**', 'dist/**'],
    },
})
