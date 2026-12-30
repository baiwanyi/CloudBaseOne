/**
 * 消费端写入路由：应用凭证校验下的评论提交，含敏感词拦截、幂等键与审核态约束。
 * 复用约定：令牌校验与 RPC 调用经 @packages/fn 注入，敏感词检测经 sensitive_word_check RPC，守卫复用内容函数公共守卫。
 * 关键约束：仅接受含 comment:write 范围的有效应用令牌；评论固定 PENDING 审核态；重复 clientRequestId 返回首次记录。
 */
import { extractBearerToken, isRecord } from 'cloudfunctionone/runtime/middleware'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { verifyAppToken, type RpcCaller } from '@packages/fn'
import { clientCommentSchema, parseBody } from './fields'
import { handleRoute, okResult, type ContentRoute } from './shared'
import type { ContentFunctionConfig } from '../lib/config'
import type { ContentScope } from '../middleware/context'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, type ContentPayload } from '../lib/response'
import { createCidrGuard, createJsonGuard, createRateGuard, createTenantGuard } from '../middleware'

const CLIENT_PATHS = {
    comments: '/client/comments',
} as const

/** 应用令牌守卫：验签 + 查凭证状态 + 校验 scope */
function createAppGuard(resolveRpc: RpcCaller, signingKey: string, requiredScope: string): HttpGuard<ContentScope> {
    return async (request, scope): Promise<void> => {
        const token = extractBearerToken(request.headers['authorization'] ?? '')
        const payload = token === null ? null : verifyAppToken(signingKey, token)
        if (payload === null) throw new ContentRequestError(401, 'AUTH_INVALID', '应用令牌无效或已过期')
        const result = await resolveRpc('api_key_resolve', {
            p_tenant_id: DEFAULT_TENANT_ID,
            p_app_key: payload.appKey,
            p_secret_hash: null,
        })
        if (!isRecord(result) || result['ok'] !== true) {
            throw new ContentRequestError(401, 'AUTH_INVALID', '应用凭证无效或已吊销')
        }
        const granted =
            isRecord(result['data']) && Array.isArray(result['data']['scopes'])
                ? result['data']['scopes'].filter((item): item is string => typeof item === 'string')
                : payload.scopes
        if (!granted.includes(requiredScope)) {
            throw new ContentRequestError(403, 'AUTH_FORBIDDEN', '应用凭证缺少所需权限范围')
        }
        scope.authMode = 'app'
        scope.uid = `app:${payload.appKey}`
        scope.tenantId = DEFAULT_TENANT_ID
        scope.permissions = granted
    }
}

/** 构造消费端写入路由 */
export function createClientRoutes(config: ContentFunctionConfig, resolveRpc: RpcCaller): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CLIENT_PATHS.comments,
            guards: [
                createCidrGuard(),
                createJsonGuard(),
                createRateGuard('public'),
                createAppGuard(resolveRpc, config.apiKey, 'comment:write'),
                createTenantGuard(),
            ],
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, '/content/client/comments', async () => {
                    const tenantId = ctx.scope.tenantId ?? DEFAULT_TENANT_ID
                    const input = parseBody(clientCommentSchema, ctx.request)
                    const check = await resolveRpc('sensitive_word_check', {
                        p_tenant_id: tenantId,
                        p_text: input.content,
                    })
                    if (!isRecord(check) || check['ok'] !== true || !isRecord(check['data'])) {
                        throw new Error('敏感词检测失败')
                    }
                    if (check['data']['level'] === 'BLOCK') {
                        throw new ContentRequestError(400, 'CONTENT_BLOCKED', '评论内容包含禁止词汇')
                    }
                    const appKey = (ctx.scope.uid ?? '').replace(/^app:/u, '')
                    const result = await resolveRpc('client_comment_submit', {
                        p_tenant_id: tenantId,
                        p_payload: {
                            publicId: input.publicId,
                            appKey,
                            clientRequestId: input.clientRequestId,
                            authorName: input.authorName ?? '',
                            content: input.content,
                        },
                    })
                    if (!isRecord(result) || result['ok'] !== true || !isRecord(result['data'])) {
                        throw new ContentRequestError(400, 'PARAMS_INVALID', '评论提交失败')
                    }
                    const data = result['data']
                    return okResult(ctx.scope, {
                        id: data['id'],
                        status: data['status'],
                        createdAt: data['createdAt'],
                    })
                }),
        },
    ]
}
