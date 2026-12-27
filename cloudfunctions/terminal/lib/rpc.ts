/**
 * 终端打印 RPC 端口：把打印机配置、模板、任务与回执函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public 下 SECURITY DEFINER 函数；
 * 写函数统一解包 {ok, data|code, message}。
 * 关键约束：全部参数化传参、不拼接 SQL；租户由守卫注入。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { TerminalRequestError } from './response'
import type { TerminalFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    CONFLICT: 409,
}

export interface TerminalRpc {
    printerList(tenantId: number, storeId: number | null): Promise<unknown>
    printerUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    templateList(tenantId: number): Promise<unknown>
    templateUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    taskCreate(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    taskPending(tenantId: number, limit: number): Promise<unknown>
    taskPendingWithScope(tenantId: number, limit: number): Promise<unknown>
    taskReport(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    taskReprint(tenantId: number, input: Record<string, unknown>): Promise<unknown>
}

function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new TerminalRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value['data'] as TData
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: TerminalFunctionConfig): TerminalRpc {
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
        printerList: (tenantId, storeId) =>
            read('printer_config_list', { p_tenant_id: tenantId, p_store_id: storeId }),
        printerUpsert: (tenantId, input) =>
            write('printer_config_upsert', { p_tenant_id: tenantId, p_payload: input }),
        templateList: (tenantId) => read('print_template_list', { p_tenant_id: tenantId }),
        templateUpsert: (tenantId, input) =>
            write('print_template_upsert', { p_tenant_id: tenantId, p_payload: input }),
        taskCreate: (tenantId, input) => write('print_task_create', { p_tenant_id: tenantId, p_payload: input }),
        taskPending: (tenantId, limit) => read('print_task_pending', { p_tenant_id: tenantId, p_limit: limit }),
        taskPendingWithScope: (tenantId, limit) =>
            read('print_task_pending_with_scope', { p_tenant_id: tenantId, p_limit: limit }),
        taskReport: (tenantId, input) => write('print_task_report', { p_tenant_id: tenantId, p_payload: input }),
        taskReprint: (tenantId, input) => write('print_task_reprint', { p_tenant_id: tenantId, p_payload: input }),
    }
}
