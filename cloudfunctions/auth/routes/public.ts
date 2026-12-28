/**
 * 认证公开路由：向消费端下发当前身份权限码与开放端点清单。
 * 复用约定：身份解析经 TenantRouteDeps 注入，开放端点清单取自 @packages/contracts 的 PUBLIC_API_ENDPOINTS。
 * 关键约束：匿名身份返回空权限码；仅返回公开只读端点，不回传令牌、租户用户或内部密钥。
 */
import { PUBLIC_API_ENDPOINTS } from '@packages/contracts'
import type { PublicApiEndpoint } from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import type { AuthScope } from '../middleware/context'
import type { TenantRouteDeps } from './tenant'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { okResult } from '../lib/response'

type AuthPayload = FunctionResponse<unknown, string>
type PublicRoute = RouteDefinition<AuthScope, AuthPayload>

/** 权限与开放端点自省结果 */
export interface PublicPermissionsResult {
    readonly authenticated: boolean
    readonly permissions: readonly string[]
    readonly endpoints: readonly PublicApiEndpoint[]
}

/** 按身份构造公开权限自省结果：匿名仅返回开放端点清单与空权限码 */
export function buildPublicPermissions(identity: TenantIdentity | null): PublicPermissionsResult {
    return {
        authenticated: identity !== null,
        permissions: identity === null ? [] : [...identity.permissions],
        endpoints: PUBLIC_API_ENDPOINTS,
    }
}

/** 创建认证公开面路由 */
export function createPublicRoutes(deps: TenantRouteDeps): readonly PublicRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/permissions',
            handler: async (ctx): Promise<DispatchResult<AuthPayload>> => {
                const identity = await deps.resolveIdentity(ctx.request.headers['authorization'])
                return okResult(ctx.scope.requestId, buildPublicPermissions(identity))
            },
        },
    ]
}
