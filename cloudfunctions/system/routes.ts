/**
 * 系统查询路由：日志审计与仪表盘监控、数据快照运维与云开发用量查询。
 * 复用约定：日志与快照路由要求 Bearer 身份与对应权限（system:log / snapshot:manage），导出额外按 IP 限流；业务经 log.service 与 snapshot.service 编排。
 * 关键约束：静态路径 /logs/export 必须先于动态路径 /logs/:id 注册；内部每日快照端点要求内部任务密钥；公开只读端点仅限流；全部端点遵循 V4 四字段包络。
 */
import { PUBLIC_API_ENDPOINTS, PermissionCode } from '@packages/contracts'
import { summarizeApiUsage } from './lib/api-usage.service'
import { runAuditorOnce } from './lib/audit-runner'
import { getCloudbaseInfo } from './lib/cloudbase-info.service'
import { SYSTEM_ACTIONS } from './lib/constants'
import {
    exportSystemLogsCsv,
    listSystemLogs,
    parseSystemLogExportQuery,
    parseSystemLogQuery,
    readSystemLogDetail,
} from './lib/log.service'
import { metrics } from './lib/metrics'
import { okResult, type SystemPayload } from './lib/response'
import {
    createSnapshot,
    deleteSnapshot,
    listSnapshots,
    parseSnapshotCreateBody,
    parseSnapshotListQuery,
    parseSnapshotRestoreBody,
    readSnapshot,
    restoreSnapshot,
    runDailySnapshot,
} from './lib/snapshot.service'
import { createAuthGuard, createExportRateGuard, createOpsInternalGuard, createPublicRateGuard } from './middleware/guards'
import type { SystemScope } from './middleware/context'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'

const guards = [createAuthGuard(PermissionCode.SYSTEM_LOG)]
const snapshotGuards = [createAuthGuard(PermissionCode.SNAPSHOT_MANAGE)]

export const routes: readonly RouteDefinition<SystemScope, SystemPayload>[] = [
    {
        method: 'GET',
        path: '/logs',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await listSystemLogs(parseSystemLogQuery(ctx.request)), SYSTEM_ACTIONS.logList),
    },
    {
        method: 'GET',
        path: '/logs/export',
        guards: [...guards, createExportRateGuard()],
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(
                ctx.scope,
                await exportSystemLogsCsv(parseSystemLogExportQuery(ctx.request), ctx.scope.uid ?? 'unknown'),
                SYSTEM_ACTIONS.logExport,
            ),
    },
    {
        method: 'GET',
        path: '/logs/:id',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await readSystemLogDetail(ctx.params['id'] ?? ''), SYSTEM_ACTIONS.logDetail),
    },
    {
        method: 'POST',
        path: '/audit/run',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await runAuditorOnce(ctx.scope.requestId), SYSTEM_ACTIONS.auditRun),
    },
    {
        method: 'GET',
        path: '/cloudbase/monitor',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, metrics.getSnapshot(), 'cloudbase/monitor'),
    },
    {
        method: 'GET',
        path: '/cloudbase/package-usage/current',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> => {
            const isForce = ctx.request.query['force'] === '1'
            return okResult(ctx.scope, await getCloudbaseInfo({ force: isForce }), 'cloudbase/package-usage/current')
        },
    },
    {
        method: 'GET',
        path: '/snapshots',
        guards: snapshotGuards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await listSnapshots(parseSnapshotListQuery(ctx.request)), SYSTEM_ACTIONS.snapshotList),
    },
    {
        method: 'POST',
        path: '/snapshots',
        guards: snapshotGuards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(
                ctx.scope,
                await createSnapshot(parseSnapshotCreateBody(ctx.request), ctx.scope.uid ?? 'unknown'),
                SYSTEM_ACTIONS.snapshotCreate,
            ),
    },
    {
        method: 'GET',
        path: '/snapshots/:id',
        guards: snapshotGuards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await readSnapshot(ctx.params['id'] ?? ''), SYSTEM_ACTIONS.snapshotDetail),
    },
    {
        method: 'POST',
        path: '/snapshots/:id/restore',
        guards: [...snapshotGuards, createExportRateGuard()],
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(
                ctx.scope,
                await restoreSnapshot(
                    ctx.params['id'] ?? '',
                    parseSnapshotRestoreBody(ctx.request),
                    ctx.scope.uid ?? 'unknown',
                ),
                SYSTEM_ACTIONS.snapshotRestore,
            ),
    },
    {
        method: 'DELETE',
        path: '/snapshots/:id',
        guards: snapshotGuards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await deleteSnapshot(ctx.params['id'] ?? ''), SYSTEM_ACTIONS.snapshotDelete),
    },
    {
        method: 'POST',
        path: '/internal/snapshots/daily',
        guards: [createOpsInternalGuard()],
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await runDailySnapshot(), SYSTEM_ACTIONS.snapshotDaily),
    },
    {
        method: 'POST',
        path: '/public/health',
        guards: [createPublicRateGuard()],
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, { status: 'ok', timestamp: new Date().toISOString() }, SYSTEM_ACTIONS.publicHealth),
    },
    {
        method: 'POST',
        path: '/public/openapi',
        guards: [createPublicRateGuard()],
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, { endpoints: PUBLIC_API_ENDPOINTS }, SYSTEM_ACTIONS.publicOpenapi),
    },
    {
        method: 'GET',
        path: '/admin/api-usage',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> => {
            const query = parseSystemLogQuery(ctx.request)
            const result = await listSystemLogs({ ...query, page: 1, pageSize: 1000 })
            return okResult(ctx.scope, { items: summarizeApiUsage(result.list) }, SYSTEM_ACTIONS.apiUsage)
        },
    },
]
