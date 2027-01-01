/**
 * 用户仪表盘偏好路由：读写当前登录用户在 tenant_usermeta 中的小部件显隐与顺序配置。
 * 复用约定：身份解析与 RPC 调用复用 tenant 路由依赖，端点只做参数校验与白名单 DTO 组装。
 * 关键约束：tenant_id 与 cloudbase_uid 一律取登录身份，禁止请求体传入；每个用户仅可读写自己的配置；
 *           参数非法 400、未登录 401、RPC 异常 503，响应遵循 V4 四字段包络。
 */
import { isRecord, parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { DASHBOARD_META_KEY, type DashboardPreferences } from '@packages/contracts'
import { authorize, callRpc, type TenantPayload, type TenantRoute, type TenantRouteDeps } from './tenant'
import { failResult, okResult } from '../lib/response'

const MAX_WIDGET_IDS = 64
const MAX_WIDGET_ID_LENGTH = 128

function parseIdList(value: unknown): readonly string[] | null {
    if (!Array.isArray(value) || value.length > MAX_WIDGET_IDS) return null
    const ids: string[] = []
    for (const item of value) {
        if (typeof item !== 'string' || item.length === 0 || item.length > MAX_WIDGET_ID_LENGTH) return null
        ids.push(item)
    }
    return ids
}

function parsePreferences(body: Record<string, unknown>): DashboardPreferences | null {
    const order = parseIdList(body['order'])
    const hidden = parseIdList(body['hidden'])
    if (order === null || hidden === null) return null
    return { order, hidden }
}

function readStoredPreferences(raw: unknown): DashboardPreferences {
    if (!isRecord(raw)) return { order: [], hidden: [] }
    return {
        order: parseIdList(raw['order']) ?? [],
        hidden: parseIdList(raw['hidden']) ?? [],
    }
}

/** 创建用户仪表盘偏好路由 */
export function createDashboardRoutes(deps: TenantRouteDeps): readonly TenantRoute[] {
    const getPreferences: TenantRoute = {
        method: 'POST',
        path: '/dashboard/preferences/get',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps)
            if ('failure' in auth) return auth.failure
            const { identity } = auth
            const rpc = await callRpc(ctx, deps, 'tenant_usermeta_get', {
                p_tenant_id: identity.tenantId,
                p_cloudbase_uid: identity.uid,
                p_meta_key: DASHBOARD_META_KEY,
            })
            if ('failure' in rpc) return rpc.failure
            return okResult(ctx.scope.requestId, readStoredPreferences(rpc.data))
        },
    }

    const savePreferences: TenantRoute = {
        method: 'POST',
        path: '/dashboard/preferences/save',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const preferences = parsePreferences(body)
            if (preferences === null) {
                return failResult(ctx.scope.requestId, 'INVALID_PARAMETER', '仪表盘配置参数不合法', 400)
            }
            const { identity } = auth
            const rpc = await callRpc(ctx, deps, 'tenant_usermeta_save', {
                p_tenant_id: identity.tenantId,
                p_cloudbase_uid: identity.uid,
                p_meta_key: DASHBOARD_META_KEY,
                p_meta_value: { order: [...preferences.order], hidden: [...preferences.hidden] },
            })
            if ('failure' in rpc) return rpc.failure
            return okResult(ctx.scope.requestId, preferences)
        },
    }

    return [getPreferences, savePreferences]
}
