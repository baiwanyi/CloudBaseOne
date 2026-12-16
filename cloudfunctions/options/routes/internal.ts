/**
 * 内部面路由：仅供服务端云函数读取单个配置值，secret 解密后返回。
 * 复用约定：租户由 body 解析；鉴权用内部密钥，取值与解密复用 lib 服务。
 * 关键约束：不做公开暴露；secret 明文只经此端点在服务端内部流转，绝不写入日志或响应缓存。
 */
import { readBody, requireStringField } from './fields'
import { handleRoute, internalGuards, type OptionRoute } from './shared'
import type { DispatchResult } from 'cloudbaseone/runtime/middleware'
import { OPTION_ACTIONS } from '../lib/constants'
import { resolveValue } from '../lib/options.service'
import { OptionsRequestError, okResult, type OptionPayload } from '../lib/response'
import { getStore } from '../lib/store'
import { createTenantGuard, requireTenant } from '../middleware'

export const internalRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/internal/get',
        guards: [...internalGuards(), createTenantGuard('body')],
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.internalGet, async () => {
                const tenantId = requireTenant(ctx.scope)
                const body = readBody(ctx.request)
                const key = requireStringField(body, 'key')
                const value = await resolveValue(getStore(), tenantId, key)
                if (value === null) throw new OptionsRequestError(404, 'NOT_FOUND', '配置项不存在')
                return okResult(ctx.scope, { key, value }, OPTION_ACTIONS.internalGet)
            }),
    },
]
