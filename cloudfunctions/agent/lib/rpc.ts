/**
 * 代理商体系 RPC 端口：把 代理商体系域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 product 同构；写入错误转 AgentRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { AgentRequestError } from './response'
import type {
    AgentScopeItem,
    AgentScopeUpsertInput,
    PublicAgentScopeItem,
} from '../../../modules/agent/agent.contracts'
import type { AgentFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    VALIDATION: 400,
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new AgentRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface AgentRpc {
    agentScopeList(tenantId: string, agentId: number | null): Promise<AgentScopeItem[]>
    agentScopeUpsert(tenantId: string, payload: AgentScopeUpsertInput): Promise<{ id: number }>
    agentScopeDelete(tenantId: string, id: number): Promise<{ id: number }>
    publicScopes(tenantId: string, agentId: number): Promise<PublicAgentScopeItem[]>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: AgentFunctionConfig): AgentRpc {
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
        publicScopes: (tenantId, agentId) =>
            read('agent_public_scopes', { p_tenant_id: tenantId, p_agent_id: agentId }),
        agentScopeList: (tenantId, agentId) => read('agent_scope_list', { p_tenant_id: tenantId, p_agent_id: agentId }),
        agentScopeUpsert: (tenantId, payload) =>
            write('agent_scope_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        agentScopeDelete: (tenantId, id) => write('agent_scope_delete', { p_tenant_id: tenantId, p_id: id }),
    }
}
