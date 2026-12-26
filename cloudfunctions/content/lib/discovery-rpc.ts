/**
 * 内容发现与审核 RPC 端口：封装搜索热词、公告、小程序模块、敏感词、内容审核与风控告警函数。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public 下 SECURITY DEFINER 函数；
 * 写函数统一解包 {ok, data|code, message}，错误按业务码映射为 ContentRequestError。
 * 关键约束：全部参数化传参、不拼接 SQL；租户由守卫注入，不接受客户端传入。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { ContentRequestError } from './response'
import type { ContentFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    FORBIDDEN: 403,
    CONFLICT: 409,
}

export interface DiscoveryRpc {
    searchLog(tenantId: number, keyword: string): Promise<{ keyword: string; heat: number }>
    hotWordList(tenantId: number, limit: number): Promise<{ items: Array<{ keyword: string; heat: number }> }>
    announcementPublicList(tenantId: number): Promise<{ items: unknown[] }>
    miniProgramItemList(tenantId: number): Promise<{ items: unknown[] }>
    sensitiveWordUpsert(
        tenantId: number,
        input: { word: string; level: 'BLOCK' | 'REVIEW'; status?: 0 | 1 },
    ): Promise<{ id: number; word: string; level: string }>
    sensitiveWordCheck(tenantId: number, text: string): Promise<{ level: string; hits: unknown[] }>
    contentAuditList(
        tenantId: number,
        query: Record<string, unknown>,
    ): Promise<{ items: unknown[]; total: number; page: number; pageSize: number }>
    contentAuditDecide(
        tenantId: number,
        input: { id: number; status: 1 | 2; auditBy?: string; reason?: string | null },
    ): Promise<{ id: number; status: number }>
    riskAlertList(
        tenantId: number,
        query: Record<string, unknown>,
    ): Promise<{ items: unknown[]; total: number; page: number; pageSize: number }>
    riskAlertHandle(tenantId: number, input: { id: number; handledBy?: string }): Promise<{ id: number; status: number }>
}

/** 解包写函数结果：ok 为真返回 data，否则按业务码抛错 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new ContentRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value['data'] as TData
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createDiscoveryRpc(config: ContentFunctionConfig): DiscoveryRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as TData
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        searchLog: (tenantId, keyword) =>
            write('search_log', { p_tenant_id: tenantId, p_payload: { keyword } }),
        hotWordList: (tenantId, limit) =>
            read('hot_word_list', { p_tenant_id: tenantId, p_limit: limit }),
        announcementPublicList: (tenantId) =>
            read('announcement_public_list', { p_tenant_id: tenantId }),
        miniProgramItemList: (tenantId) =>
            read('mini_program_item_list', { p_tenant_id: tenantId }),
        sensitiveWordUpsert: (tenantId, input) =>
            write('sensitive_word_upsert', { p_tenant_id: tenantId, p_payload: input }),
        sensitiveWordCheck: (tenantId, text) =>
            write('sensitive_word_check', { p_tenant_id: tenantId, p_text: text }),
        contentAuditList: (tenantId, query) =>
            read('content_audit_list', { p_tenant_id: tenantId, p_query: query }),
        contentAuditDecide: (tenantId, input) =>
            write('content_audit_decide', {
                p_tenant_id: tenantId,
                p_payload: { ...input, auditBy: input.auditBy ?? 'unknown' },
            }),
        riskAlertList: (tenantId, query) =>
            read('risk_alert_list', { p_tenant_id: tenantId, p_query: query }),
        riskAlertHandle: (tenantId, input) =>
            write('risk_alert_handle', {
                p_tenant_id: tenantId,
                p_payload: { ...input, handledBy: input.handledBy ?? 'unknown' },
            }),
    }
}
