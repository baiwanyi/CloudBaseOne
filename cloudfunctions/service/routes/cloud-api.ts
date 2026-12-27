/**
 * 云调用服务端代理与端云灰度路由：小程序码生成、外向屏状态推送与灰度网关下发。
 * 复用约定：复用 @packages/fn 的微信开放接口客户端与 scene_token 校验，密钥仅存服务端。
 * 关键约束：端侧不接触 access_token；灰度网关仅从白名单域名下发且由端侧二次校验；外向屏推送走内部密钥守卫。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import {
    SceneCustomerError,
    WechatOpenApiError,
    type SceneCustomerVerifier,
    type WechatOpenApiClient,
} from '@packages/fn'
import { PermissionCode } from '@packages/contracts'
import { readEnvString } from '@packages/fn'
import {
    handleRoute,
    publicGuards,
    internalGuards,
    type ServiceRoute,
} from './shared'
import { createTerminalOrSessionGuard } from '@packages/fn'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
} from '../middleware'
import type { ServiceFunctionConfig } from '../lib/config'
import { ServiceRequestError, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const codeSchema = z.object({
    sceneToken: z.string().regex(/^[a-f0-9]{64}$/u, '场景令牌格式不合法'),
    wxLoginCode: z.string().trim().min(1).max(128),
    scene: z.string().trim().regex(/^[A-Za-z0-9_-]{1,32}$/u, '场景参数不合法'),
    page: z.string().trim().max(128).optional(),
})
const displaySchema = z.object({
    storeId: z.number().int().positive(),
    state: z.record(z.string(), z.unknown()),
})
const gatewaySchema = z.object({ version: z.string().trim().min(1).max(64) })
const publicDisplaySchema = z.object({
    storeId: z.number().int().positive(),
    state: z.enum(['IDLE', 'QR_READY', 'PAID']),
})

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ServiceRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createCloudApiRoutes(
    deps: {
        readonly config: ServiceFunctionConfig
        readonly client: WechatOpenApiClient
        readonly verifier: SceneCustomerVerifier
        readonly displayState: (tenantId: number, input: { storeId: number; state: Record<string, unknown> }) => Promise<unknown>
    },
): readonly ServiceRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/mini-program-code/get',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.mini-program-code.get', async () => {
                    const input = parseBody(codeSchema, ctx.request.rawBody)
                    try {
                        await deps.verifier({
                            tenantId: requireTenant(ctx.scope),
                            sceneToken: input.sceneToken,
                            wxLoginCode: input.wxLoginCode,
                        })
                    } catch (error) {
                        if (error instanceof SceneCustomerError) {
                            throw new ServiceRequestError(error.status, error.code, error.message)
                        }
                        throw error
                    }
                    try {
                        const imageBase64 = await deps.client.getMiniProgramCode(input.scene, input.page)
                        return okResult(ctx.scope, { imageBase64 }, 'public.mini-program-code.get')
                    } catch (error) {
                        if (error instanceof WechatOpenApiError) {
                            throw new ServiceRequestError(error.status, error.code, error.message)
                        }
                        throw error
                    }
                }),
        },
        {
            method: 'POST',
            path: '/internal/display/push',
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'internal.display.push', async () => {
                    const input = parseBody(displaySchema, ctx.request.rawBody)
                    const data = await deps.displayState(requireTenant(ctx.scope), {
                        storeId: input.storeId,
                        state: input.state,
                    })
                    return okResult(ctx.scope, data, 'internal.display.push')
                }),
        },
        {
            method: 'POST',
            path: '/public/display/state',
            guards: [
                createCidrGuard(),
                createJsonGuard(),
                createRateGuard('write'),
                createTerminalOrSessionGuard(
                    readEnvString('TERMINAL_SESSION_KEY'),
                    PermissionCode.ORDER_UPDATE,
                    createSessionGuard(PermissionCode.ORDER_UPDATE),
                ),
                createTenantGuard(),
            ],
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.display.state', async () => {
                    const input = parseBody(publicDisplaySchema, ctx.request.rawBody)
                    const data = await deps.displayState(requireTenant(ctx.scope), {
                        storeId: input.storeId,
                        state: { state: input.state, updatedAt: new Date().toISOString() },
                    })
                    return okResult(ctx.scope, data, 'public.display.state')
                }),
        },
        {
            method: 'POST',
            path: '/public/gateway/route',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, 'public.gateway.route', async () => {
                    const { version } = parseBody(gatewaySchema, ctx.request.rawBody)
                    const gatewayBase = deps.config.grayVersions.includes(version)
                        && deps.config.grayGatewayHosts.length > 0
                        ? `https://${deps.config.grayGatewayHosts[0]}`
                        : null
                    return okResult(ctx.scope, { gatewayBase }, 'public.gateway.route')
                }),
        },
    ]
}
