/**
 * 日志查询路由：系统日志分页/详情/导出与登录日志/告警查询。
 * 复用约定：路由级守卫统一要求会话与 log:read 权限，导出额外按 IP 限流；业务经 log.service 编排。
 * 关键约束：静态路径 /logs/export 必须先于动态路径 /logs/:id 注册；全部端点遵循 V4 四字段包络。
 */
import { PermissionCode } from '@packages/contracts'
import { runAuditorOnce } from './lib/audit-runner'
import { SYSTEM_ACTIONS } from './lib/constants'
import {
    exportSystemLogsCsv,
    listActiveAlerts,
    listLoginLogs,
    listSystemLogs,
    parseLoginLogQuery,
    parseSystemLogQuery,
    readSystemLogDetail,
} from './lib/log.service'
import { okResult, type SystemPayload } from './lib/response'
import { createAuthGuard, createExportRateGuard } from './middleware/guards'
import type { SystemScope } from './middleware/context'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'

const guards = [createAuthGuard(PermissionCode.LOGS_READ)]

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
            okResult(ctx.scope, await exportSystemLogsCsv(parseSystemLogQuery(ctx.request)), SYSTEM_ACTIONS.logExport),
    },
    {
        method: 'GET',
        path: '/logs/:id',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await readSystemLogDetail(ctx.params['id'] ?? ''), SYSTEM_ACTIONS.logDetail),
    },
    {
        method: 'GET',
        path: '/login-logs',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await listLoginLogs(parseLoginLogQuery(ctx.request)), SYSTEM_ACTIONS.loginLogList),
    },
    {
        method: 'GET',
        path: '/login-logs/alerts',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, { list: await listActiveAlerts() }, SYSTEM_ACTIONS.loginAlerts),
    },
    {
        method: 'POST',
        path: '/audit/run',
        guards,
        handler: async (ctx): Promise<DispatchResult<SystemPayload>> =>
            okResult(ctx.scope, await runAuditorOnce(ctx.scope.requestId), SYSTEM_ACTIONS.auditRun),
    },
]
