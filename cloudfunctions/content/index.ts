/**
 * 内容云函数入口：单一 Web 函数承载公开读取与管理两类流量。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 与会话源在本函数装配。
 * 关键约束：网关可能剥掉 /content 前缀，进入路由前补回；未识别异常只回固定文案，不回显数据库错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import { API_SECURITY_HEADERS, createLogSink, createTenantRpcCaller, runCompletionLog, withRequestIdHeader } from '@packages/fn'
import { getConfig } from './lib/config'
import { createDiscoveryRpc } from './lib/discovery-rpc'
import { createMiniprogramContentRpc } from './lib/miniprogram-content-rpc'
import { failResult, notFoundResult } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createSiteUnpublishClient } from './lib/site-unpublish'
import { createCloudBaseRpc as createSiteRpc } from './lib/sites/rpc'
import { createCloudBaseStorage as createSiteStorage } from './lib/sites/storage'
import { createContentScope, type ContentScope } from './middleware'
import { buildRoutes } from './routes'
import { createClientRoutes } from './routes/client'
import { createDiscoveryRoutes } from './routes/discovery'
import { createMiniprogramContentRoutes } from './routes/miniprogram'
import { contentNormalizer } from './routes/shared'
import { createSitePublicRoutes } from './routes/sites/public'
import { createSiteWebhookRoutes } from './routes/sites/webhook'
import type { ContentPayload } from './lib/response'

const config = getConfig()
const rpc = createCloudBaseRpc(config)
const discovery = createDiscoveryRpc(config)
const siteDeps = { rpc: createSiteRpc(config), storage: createSiteStorage(config), config }
const routerMain = defineFunction<ContentScope, ContentPayload>({
    pathPrefix: API_PREFIX,
    createScope: createContentScope,
    createRequestId,
    routes: [
        ...buildRoutes(rpc, createSiteUnpublishClient(config), siteDeps),
        ...createSitePublicRoutes(siteDeps.rpc),
        ...createSiteWebhookRoutes(siteDeps),
        ...createClientRoutes(config, discovery, createTenantRpcCaller(config)),
        ...createDiscoveryRoutes(discovery),
        ...createMiniprogramContentRoutes(createMiniprogramContentRpc(config)),
    ],
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<ContentPayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: contentNormalizer,
    shouldAwaitCompletion: true,
    onCompleted: async (input): Promise<void> => {
        const scope = input.scope
        await runCompletionLog(
            {
                scope,
                result: input.result,
                method: input.method,
                path: input.path,
                durationMs: performance.now() - scope.startMono,
                action: scope.action,
                uid: scope.uid,
                tenantId: scope.tenantId,
                authMode: scope.authMode,
            },
            createLogSink(getConfig),
        )
    },
})

export async function main(event: unknown): Promise<HttpResponse> {
    return routerMain(withPath(event, readHttpPath(event)))
}
