/**
 * 服务云函数按域路由装配：保持 /service/* 路径与函数边界不变，仅按业务域组织 8 组路由。
 * 复用约定：复用 service 现有 RPC、存储、订阅与微信客户端工厂，域内依赖由本文件统一构造并注入路由。
 * 关键约束：路由展开顺序与拆分前一致；/public/display/state 暂留 cloud-api 域，避免变更网关与小程序端点。
 */
import {
    createLazySceneCustomerVerifier,
    createTenantRpcCaller,
    createWechatOpenApiClient,
} from '@packages/fn'
import { createCloudApiRoutes } from './cloud-api'
import { createCsRoutes } from './cs'
import { createMiniViewRoutes } from './mini-view'
import { createNotifySubscribeRoutes } from './notify-subscribe'
import { createOfflineRpc, createOfflineRoutes } from './offline'
import { createTerminalSyncRoutes } from './terminal-sync'
import { buildRoutes } from './index'
import type { ServiceFunctionConfig } from '../lib/config'
import type { ServiceRoute } from './shared'
import { createCsRpc } from '../lib/cs-rpc'
import { createCloudBaseRpc } from '../lib/rpc'
import { createCloudBaseStorage } from '../lib/storage'
import { createWechatSubscriptionSender, type SubscriptionSender } from '../lib/wechat-subscribe'

/** 按业务域划分的路由集合 */
export interface ServiceDomainRoutes {
    readonly file: readonly ServiceRoute[]
    readonly mall: readonly ServiceRoute[]
    readonly miniprogram: readonly ServiceRoute[]
}

/** 构造订阅消息发送器；小程序凭据缺失时不提供发送能力 */
function createSubscriptionSender(config: ServiceFunctionConfig): SubscriptionSender | null {
    if (config.wechatMiniAppId === null || config.wechatMiniAppSecret === null) return null
    return createWechatSubscriptionSender({
        appId: config.wechatMiniAppId,
        appSecret: config.wechatMiniAppSecret,
    })
}

/** 按默认文件域、商城域与小程序域装配全部路由，保持原有顺序 */
export function createServiceDomainRoutes(config: ServiceFunctionConfig): ServiceDomainRoutes {
    const rpc = createCloudBaseRpc(config)
    const storage = createCloudBaseStorage(config)
    const subscriptionSender = createSubscriptionSender(config)
    const offlineRpc = createOfflineRpc(config)
    const tenantRpcCaller = createTenantRpcCaller(config)
    const sceneCustomerVerifier = createLazySceneCustomerVerifier(config)
    const wechatCredentials = config.wechatMiniAppId !== null && config.wechatMiniAppSecret !== null
        ? { appId: config.wechatMiniAppId, appSecret: config.wechatMiniAppSecret }
        : null

    return {
        file: buildRoutes(
            rpc,
            { storage, mediaCdnDomain: config.mediaCdnDomain },
            { subscriptionSender },
        ),
        mall: createCsRoutes(createCsRpc(config)),
        miniprogram: [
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
    }
}
