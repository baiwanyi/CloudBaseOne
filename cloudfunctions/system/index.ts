/**
 * 日志查询云函数入口：单一 Web 函数承载系统日志与登录日志的查询、详情与导出。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；完成钩子复用 @cloudbaseone/fn 统一日志。
 * 关键约束：网关可能剥掉 /system 前缀，进入路由前补回；跳过日志查询路径的写操作记录避免自扰动；不回显数据库内部错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import { createRequestId, DEFAULT_SECURITY_HEADERS, type DispatchResult, type HttpResponse } from 'cloudfunctionone/runtime/middleware'
import { failResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { createLogSink, runCompletionLog } from '@cloudbaseone/fn'
import { getConfig } from './lib/config'
import { systemNormalizer } from './lib/response'
import { createSystemScope, type SystemScope } from './middleware/context'
import { API_PREFIX, readHttpPath, withPath } from './route-path'
import { routes } from './routes'
import type { SystemPayload } from './lib/response'

const routerMain = defineFunction<SystemScope, SystemPayload>({
    pathPrefix: API_PREFIX,
    createScope: createSystemScope,
    createRequestId,
    routes,
    securityHeaders: DEFAULT_SECURITY_HEADERS,
    onMiss: (ctx, miss): DispatchResult<SystemPayload> => ({
        status: miss.status === 404 ? 404 : 405,
        payload: failResponse(
            ctx.scope.requestId,
            miss.status === 404 ? 'NOT_FOUND' : 'METHOD_NOT_ALLOWED',
            miss.status === 404 ? '接口不存在' : '方法不允许',
        ),
    }),
    normalizeError: systemNormalizer,
    shouldAwaitCompletion: true,
    onCompleted: async (input): Promise<void> => {
        const scope = input.scope
        await runCompletionLog({
            scope,
            result: input.result,
            method: input.method,
            path: input.path,
            durationMs: performance.now() - scope.startMono,
            action: scope.action,
            uid: scope.uid,
            tenantId: null,
            authMode: null,
        }, createLogSink(getConfig), ['/logs', '/login-logs'])
    },
})

export async function main(event: unknown): Promise<HttpResponse> {
    return routerMain(withPath(event, readHttpPath(event)))
}
