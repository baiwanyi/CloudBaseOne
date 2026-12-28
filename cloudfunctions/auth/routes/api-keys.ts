/**
 * 应用凭证路由：管理端签发/列出/吊销应用凭证，消费端以 appKey/appSecret 换取短期受限令牌。
 * 复用约定：身份解析与 RPC 调用经 TenantRouteDeps 注入；令牌签发与摘要计算复用 @packages/fn。
 * 关键约束：appSecret 明文仅在签发响应返回一次，数据库仅存 SHA-256 摘要；管理端点要求 api:manage；令牌签发独立限流。
 */
import { isRecord, parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID, PermissionCode } from '@packages/contracts'
import { createAppKey, createAppSecret, hashAppSecret, issueAppToken } from '@packages/fn'
import { authorize, type TenantRouteDeps } from './tenant'
import type { AuthScope } from '../middleware/context'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { failResult, okResult } from '../lib/response'
import { createTokenRateGuard } from '../middleware/guards'

type AuthPayload = FunctionResponse<unknown, string>
type ApiKeyRoute = RouteDefinition<AuthScope, AuthPayload>

const TOKEN_TTL_SECONDS = 3600

/** 读取请求体中的非空字符串字段 */
function readString(body: Record<string, unknown>, key: string, maxLength = 128): string | null {
    const value = body[key]
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length === 0 || trimmed.length > maxLength ? null : trimmed
}

/** 解包 api_key_* RPC 的 {ok,data|code} 结果 */
async function callKeyRpc(
    deps: TenantRouteDeps,
    fn: string,
    args: Record<string, unknown>,
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; code: string }> {
    const result = await deps.callRpc(fn, args)
    if (!isRecord(result) || typeof result['ok'] !== 'boolean') return { ok: false, code: 'RPC_INVALID' }
    if (!result['ok']) return { ok: false, code: typeof result['code'] === 'string' ? result['code'] : 'FAILED' }
    return { ok: true, data: isRecord(result['data']) ? result['data'] : {} }
}

/** 创建应用凭证管理路由与令牌签发路由 */
export function createApiKeyRoutes(deps: TenantRouteDeps, signingKey: string): readonly ApiKeyRoute[] {
    const adminRoute: ApiKeyRoute = {
        method: 'POST',
        path: '/admin/api-keys',
        handler: async (ctx): Promise<DispatchResult<AuthPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.API_MANAGE)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const action = readString(body, 'action', 16)
            const tenantId = auth.identity.tenantId
            if (action === 'list') {
                const outcome = await callKeyRpc(deps, 'api_key_list', { p_tenant_id: tenantId })
                if (!outcome.ok) return failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '应用凭证服务暂不可用', 503)
                return okResult(ctx.scope.requestId, { items: outcome.data['items'] ?? [] })
            }
            if (action === 'revoke') {
                const appKey = readString(body, 'appKey', 36)
                if (appKey === null) return failResult(ctx.scope.requestId, 'PARAMS_INVALID', '缺少 appKey', 400)
                const outcome = await callKeyRpc(deps, 'api_key_revoke', { p_tenant_id: tenantId, p_app_key: appKey })
                if (!outcome.ok) return failResult(ctx.scope.requestId, 'NOT_FOUND', '应用凭证不存在', 404)
                return okResult(ctx.scope.requestId, outcome.data)
            }
            if (action === 'create') {
                const appName = readString(body, 'appName', 64)
                const scopes = body['scopes']
                if (appName === null || !Array.isArray(scopes) || !scopes.every((item): item is string => typeof item === 'string' && item.length > 0)) {
                    return failResult(ctx.scope.requestId, 'PARAMS_INVALID', '应用名称或权限范围不合法', 400)
                }
                const appKey = createAppKey()
                const appSecret = createAppSecret()
                const outcome = await callKeyRpc(deps, 'api_key_create', {
                    p_tenant_id: tenantId,
                    p_payload: {
                        appKey,
                        appName,
                        secretHash: hashAppSecret(appSecret),
                        scopes,
                        ...(typeof body['expiresAt'] === 'string' && body['expiresAt'].length > 0
                            ? { expiresAt: body['expiresAt'] }
                            : {}),
                    },
                })
                if (!outcome.ok) {
                    const status = outcome.code === 'CONFLICT' ? 409 : 400
                    return failResult(ctx.scope.requestId, outcome.code, '应用凭证创建失败', status)
                }
                return okResult(ctx.scope.requestId, { ...outcome.data, appSecret })
            }
            return failResult(ctx.scope.requestId, 'PARAMS_INVALID', '不支持的操作类型', 400)
        },
    }

    const tokenRoute: ApiKeyRoute = {
        method: 'POST',
        path: '/public/app-token',
        guards: [createTokenRateGuard()],
        handler: async (ctx): Promise<DispatchResult<AuthPayload>> => {
            const body = parseJsonObject(ctx.request.rawBody)
            const appKey = readString(body, 'appKey', 36)
            const appSecret = readString(body, 'appSecret', 128)
            if (appKey === null || appSecret === null) {
                return failResult(ctx.scope.requestId, 'PARAMS_INVALID', '缺少应用凭证', 400)
            }
            const outcome = await callKeyRpc(deps, 'api_key_resolve', {
                p_tenant_id: DEFAULT_TENANT_ID,
                p_app_key: appKey,
                p_secret_hash: hashAppSecret(appSecret),
            })
            if (!outcome.ok) return failResult(ctx.scope.requestId, 'UNAUTHORIZED', '应用凭证无效或已过期', 401)
            const scopes = Array.isArray(outcome.data['scopes'])
                ? outcome.data['scopes'].filter((item): item is string => typeof item === 'string')
                : []
            return okResult(ctx.scope.requestId, {
                token: issueAppToken(signingKey, { appKey, scopes }, TOKEN_TTL_SECONDS),
                expiresIn: TOKEN_TTL_SECONDS,
                scopes,
            })
        },
    }

    return [adminRoute, tokenRoute]
}
