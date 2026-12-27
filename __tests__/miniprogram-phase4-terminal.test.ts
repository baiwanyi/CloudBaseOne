/**
 * 周期四终端云端测试：校验打印补打独立审计与离线健康检查/分级同步端点的守卫与入参约束。
 * 复用约定：内存 RPC 桩驱动，上下文由各域 scope 工厂构造，不连接数据库。
 * 关键约束：补打原因与操作人由服务端注入；离线补录与同步事件强制租户归属与幂等。
 */
import { describe, expect, it, vi } from 'vitest'
import type { OfflineRpc } from '../cloudfunctions/service/routes/offline'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { TERMINAL_SYNC_PATHS, createTerminalSyncRoutes } from '../cloudfunctions/service/routes/terminal-sync'
import { createTerminalScope } from '../cloudfunctions/terminal/middleware'
import { createBusinessRoutes } from '../cloudfunctions/terminal/routes/business'
import { TERMINAL_PATHS } from '../cloudfunctions/terminal/routes/shared'

const NOW = 1_800_000_000_000

function makeCtx<TScope extends { tenantId: number | null; uid: string | null; requestId: string; startedAt: number }>(
    createScope: (seed: { requestId: string; startedAt: number }) => TScope,
    path: string,
    body: Record<string, unknown>,
) {
    const rawBody = JSON.stringify(body)
    const scope = createScope({ requestId: 'req-5', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-staff'
    return {
        request: {
            event: null,
            requestId: 'req-5',
            startedAt: NOW,
            method: 'POST',
            rawPath: path,
            path,
            headers: { 'content-type': 'application/json' },
            query: {},
            rawBody,
            bodyBytes: rawBody.length,
            bodyDigest: '',
            clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

const serviceCtx = (path: string, body: Record<string, unknown>) => makeCtx(createServiceScope, path, body)
const terminalCtx = (path: string, body: Record<string, unknown>) => makeCtx(createTerminalScope, path, body)

function offlineRpc(overrides: Partial<OfflineRpc> = {}): OfflineRpc {
    return {
        submit: vi.fn(async () => ({ id: 1 })),
        list: vi.fn(async () => ({ items: [] })),
        resolve: vi.fn(async () => ({ id: 1, status: 1 })),
        syncPush: vi.fn(async () => ({ id: 1, syncLevel: 'DELAYED' })),
        syncStatus: vi.fn(async () => ({ items: [] })),
        displayState: vi.fn(async () => ({ version: 1 })),
        approveDual: vi.fn(async () => ({ id: 1, status: 1 })),
        takeoutReconcile: vi.fn(async () => ({})),
        ...overrides,
    }
}

describe('A11 打印补打独立审计', () => {
    it('手动补打注入操作人并调用 print_task_reprint', async () => {
        const taskReprint = vi.fn(async () => ({ id: 1, isReprint: true }))
        const route = createBusinessRoutes({ taskReprint })
            .find((item) => item.path === TERMINAL_PATHS.businessPrintReprint)
        const result = await route?.handler(terminalCtx(TERMINAL_PATHS.businessPrintReprint, {
            taskId: 7, reason: '卡纸重打',
        }))
        expect(result?.status).toBe(200)
        expect(taskReprint).toHaveBeenCalledWith(1, {
            taskId: 7, reason: '卡纸重打', operator: 'uid-staff',
        })
    })

    it('非法任务编号返回 400', async () => {
        const taskReprint = vi.fn(async () => ({}))
        const route = createBusinessRoutes({ taskReprint })
            .find((item) => item.path === TERMINAL_PATHS.businessPrintReprint)
        await expect(route?.handler(terminalCtx(TERMINAL_PATHS.businessPrintReprint, { taskId: 0 })))
            .rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        expect(taskReprint).not.toHaveBeenCalled()
    })
})

describe('A12 离线健康检查与分级同步', () => {
    it('健康检查返回健康态并透传租户', async () => {
        const route = createTerminalSyncRoutes(offlineRpc(), null)
            .find((item) => item.path === TERMINAL_SYNC_PATHS.businessOfflineHealth)
        const result = await route?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessOfflineHealth, {}))
        expect(result?.status).toBe(200)
        expect((result?.payload as { result: { healthy: boolean; requiresOffline: boolean } }).result)
            .toMatchObject({ healthy: true, requiresOffline: false })
    })

    it('草稿状态、同步草稿与审批分别调用对应 RPC 并注入会话操作人', async () => {
        const rpc = offlineRpc()
        const routes = createTerminalSyncRoutes(rpc, null)
        await routes.find((item) => item.path === TERMINAL_SYNC_PATHS.businessOfflineDraftStatus)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessOfflineDraftStatus, { limit: 20 }))
        await routes.find((item) => item.path === TERMINAL_SYNC_PATHS.businessOfflineSyncDraft)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessOfflineSyncDraft, {
                clientEventId: 'evt-1', payload: { orderNo: 'MALL1' },
            }))
        await routes.find((item) => item.path === TERMINAL_SYNC_PATHS.adminOfflineApprove)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.adminOfflineApprove, {
                id: 3, storeManagerUid: 'uid-manager', financeUid: 'uid-finance',
            }))
        expect(rpc.list).toHaveBeenCalledWith(1, 20)
        expect(rpc.submit).toHaveBeenCalledWith(1, expect.objectContaining({
            clientEventId: 'evt-1', operator: 'uid-staff',
        }))
        expect(rpc.approveDual).toHaveBeenCalledWith(1, {
            id: 3, storeManagerUid: 'uid-manager', financeUid: 'uid-finance',
        })
    })

    it('分级同步推送与状态查询按租户与 sync_level 校验', async () => {
        const rpc = offlineRpc()
        const routes = createTerminalSyncRoutes(rpc, null)
        await routes.find((item) => item.path === TERMINAL_SYNC_PATHS.businessSyncPush)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessSyncPush, {
                entityType: 'ORDER', entityId: 9, syncLevel: 'DELAYED', payload: { note: '草稿' },
            }))
        await routes.find((item) => item.path === TERMINAL_SYNC_PATHS.businessSyncStatus)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessSyncStatus, { status: 0 }))
        expect(rpc.syncPush).toHaveBeenCalledWith(1, expect.objectContaining({
            entityType: 'ORDER', entityId: 9, syncLevel: 'DELAYED', operator: 'uid-staff',
        }))
        expect(rpc.syncStatus).toHaveBeenCalledWith(1, 0)
    })

    it('同步事件非法级别与非法审批状态返回 400', async () => {
        const routes = createTerminalSyncRoutes(offlineRpc(), null)
        await expect(routes.find((item) => item.path === TERMINAL_SYNC_PATHS.businessSyncPush)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.businessSyncPush, {
                entityType: 'ORDER', entityId: 9, syncLevel: 'INVALID',
            }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(routes.find((item) => item.path === TERMINAL_SYNC_PATHS.adminOfflineApprove)
            ?.handler(serviceCtx(TERMINAL_SYNC_PATHS.adminOfflineApprove, {
                id: 3, storeManagerUid: 'same-uid', financeUid: 'same-uid',
            }))).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })
})
