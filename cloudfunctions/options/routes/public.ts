/**
 * 公开面路由：登录前的配置批量读取，仅放行公开白名单键。
 * 复用约定：租户由 body 解析；入参经 zod schema 校验，批量校验与非加密过滤复用 lib 服务。
 * 关键约束：无鉴权仅限流；非白名单与 secret 键静默忽略，只回非加密明文值，阻断枚举与泄露。
 */
import { batchSchema, parseBody } from './fields'
import { handleRoute, publicGuards, type OptionRoute } from './shared'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { OPTION_ACTIONS } from '../lib/constants'
import { batchPublicValues } from '../lib/options.service'
import { okResult, type OptionPayload } from '../lib/response'
import { getStore } from '../lib/store'
import { createTenantGuard, requireTenant } from '../middleware'

export const publicRoutes: readonly OptionRoute[] = [
    {
        method: 'POST',
        path: '/public/batch',
        guards: [...publicGuards(), createTenantGuard('body')],
        handler: async (ctx): Promise<DispatchResult<OptionPayload>> =>
            handleRoute(ctx.scope, OPTION_ACTIONS.batch, async () => {
                const tenantId = requireTenant(ctx.scope)
                const { keys } = parseBody(batchSchema, ctx.request)
                const values = await batchPublicValues(getStore(), tenantId, keys)
                return okResult(ctx.scope, { values }, OPTION_ACTIONS.batch)
            }),
    },
]
