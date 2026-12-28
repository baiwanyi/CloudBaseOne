import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const rootDir = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@apps\/(.*)$/, replacement: resolve(rootDir, 'apps/src/$1') },
            { find: /^@components\/(.*)$/, replacement: resolve(rootDir, 'packages/shadcn/$1') },
            { find: /^@packages\/(.*)$/, replacement: resolve(rootDir, 'packages/$1') },
            { find: /^@project-config$/, replacement: resolve(rootDir, 'cloudbaseone.config.ts') },
            { find: /^@modules\/(.*)$/, replacement: resolve(rootDir, 'modules/$1') },
            { find: /^@business-permission$/, replacement: resolve(rootDir, 'packages/contracts/permission-extension.ts') },
            { find: /^@business-credit$/, replacement: resolve(rootDir, 'packages/fn/credit-extension.ts') },
            { find: /^@business-scene-customer$/, replacement: resolve(rootDir, 'packages/fn/scene-customer-extension.ts') },
            { find: /^@business-terminal-session$/, replacement: resolve(rootDir, 'packages/fn/terminal-session-extension.ts') },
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
        // 只扫描统一的 __tests__ 目录；cloudbaseone 经 workspace 软链纳入，
        // 但它有自己的 vitest 配置与 setup-env，不能用本仓链路执行，故不走全局扫描
        include: ['__tests__/**/*.test.ts'],
        exclude: ['**/node_modules/**', 'node_modules/**', 'dist/**'],
    },
})
