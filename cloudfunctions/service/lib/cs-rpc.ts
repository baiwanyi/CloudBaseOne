/**
 * 智能客服 RPC 端口：封装题库、会话、消息与三级路由 PG 函数。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public 下 SECURITY DEFINER 函数；
 * 写函数统一解包 {ok, data|code, message}。
 * 关键约束：全部参数化传参、不拼接 SQL；租户由守卫注入，不接受客户端传入。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { ServiceRequestError } from './response'
import type { ServiceFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    QUOTA_EXCEEDED: 429,
    CONFLICT: 409,
}

export interface CsRpc {
    sessionOpen(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    messageAppend(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    faqList(tenantId: number): Promise<unknown>
    sessionList(tenantId: number, limit: number): Promise<unknown>
    messageList(tenantId: number, sessionId: number): Promise<unknown>
    faqUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
}

function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new ServiceRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value['data'] as TData
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCsRpc(config: ServiceFunctionConfig): CsRpc {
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
        sessionOpen: (tenantId, input) => write('cs_session_open', { p_tenant_id: tenantId, p_payload: input }),
        messageAppend: (tenantId, input) => write('cs_message_append', { p_tenant_id: tenantId, p_payload: input }),
        faqList: (tenantId) => read('cs_faq_list', { p_tenant_id: tenantId }),
        sessionList: (tenantId, limit) => read('cs_session_list', { p_tenant_id: tenantId, p_limit: limit }),
        messageList: (tenantId, sessionId) =>
            read('cs_message_list', { p_tenant_id: tenantId, p_session_id: sessionId }),
        faqUpsert: (tenantId, input) => write('cs_faq_upsert', { p_tenant_id: tenantId, p_payload: input }),
    }
}
