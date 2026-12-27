/**
 * 服务云函数入口：单一 Web 函数承载分类、品牌、属性、服务与服务管理接口。
 * 复用约定：事件归一、路由匹配、守卫链与响应渲染由 runtime 编排；RPC 与会话源在本函数装配。
 * 关键约束：网关可能剥掉 /service 前缀，进入路由前补回；未识别异常只回固定文案，不回显数据库错误。
 */
import { defineFunction } from 'cloudfunctionone/runtime/core'
import {
    createRequestId,
    type DispatchResult,
    type HttpResponse,
} from 'cloudfunctionone/runtime/middleware'
import {
    API_SECURITY_HEADERS,
    createLazySceneCustomerVerifier,
    createLogSink,
    createTenantRpcCaller,
    createWechatOpenApiClient,
    runCompletionLog,
    withRequestIdHeader,
} from '@packages/fn'
import { getConfig } from './lib/config'
import { createCsRpc } from './lib/cs-rpc'
import { failResult, notFoundResult, type ServicePayload } from './lib/response'
import { API_PREFIX, readHttpPath, withPath } from './lib/route-path'
import { createCloudBaseRpc } from './lib/rpc'
import { createCloudBaseStorage } from './lib/storage'
import { createWechatSubscriptionSender, type SubscriptionSender } from './lib/wechat-subscribe'
import { createServiceScope, type ServiceScope } from './middleware'
import { buildRoutes } from './routes'
import { createCloudApiRoutes } from './routes/cloud-api'
import { createCsRoutes } from './routes/cs'
import { createMiniViewRoutes } from './routes/mini-view'
import { createNotifySubscribeRoutes } from './routes/notify-subscribe'
import { createOfflineRpc, createOfflineRoutes } from './routes/offline'
import { serviceNormalizer } from './routes/shared'
import { createTerminalSyncRoutes } from './routes/terminal-sync'
import type { ServiceFunctionConfig } from './lib/config'

function createSubscriptionSender(config: ServiceFunctionConfig): SubscriptionSender | null {
    if (config.wechatMiniAppId === null || config.wechatMiniAppSecret === null) return null
    return createWechatSubscriptionSender({
        appId: config.wechatMiniAppId,
        appSecret: config.wechatMiniAppSecret,
    })
}

const config = getConfig()
const rpc = createCloudBaseRpc(config)
const storage = createCloudBaseStorage(config)
const subscriptionSender = createSubscriptionSender(config)
const offlineRpc = createOfflineRpc(config)
const tenantRpcCaller = createTenantRpcCaller(config)
const sceneCustomerVerifier = createLazySceneCustomerVerifier(config)
const wechatCredentials = config.wechatMiniAppId !== null && config.wechatMiniAppSecret !== null
    ? { appId: config.wechatMiniAppId, appSecret: config.wechatMiniAppSecret }
    : null
const routerMain = defineFunction<ServiceScope, ServicePayload>({
    pathPrefix: API_PREFIX,
    createScope: createServiceScope,
    createRequestId,
    routes: [
        ...buildRoutes(rpc, { storage, mediaCdnDomain: config.mediaCdnDomain }, { subscriptionSender }),
        ...createCsRoutes(createCsRpc(config)),
        ...createOfflineRoutes(offlineRpc),
        ...createTerminalSyncRoutes(offlineRpc, config.offlineCredentialKey),
        ...createCloudApiRoutes({
            config,
            client: createWechatOpenApiClient(wechatCredentials),
            verifier: sceneCustomerVerifier,
            displayState: offlineRpc.displayState,
        }),
        ...createMiniViewRoutes(tenantRpcCaller),
        ...createNotifySubscribeRoutes(tenantRpcCaller, sceneCustomerVerifier),
    ],
    securityHeaders: API_SECURITY_HEADERS,
    resolveResponseHeaders: withRequestIdHeader,
    onMiss: (ctx, miss): DispatchResult<ServicePayload> =>
        miss.status === 404
            ? notFoundResult(ctx.scope)
            : failResult(ctx.scope, 405, 'METHOD_NOT_ALLOWED', `该路径只接受 ${miss.allowed.join('、')}`),
    normalizeError: serviceNormalizer,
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
