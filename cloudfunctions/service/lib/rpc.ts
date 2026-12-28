/**
 * 文件 RPC 端口：把 PostgREST 文件域函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，写入错误转 ServiceRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type {
    FileDetail,
    FileItem,
    FileListInput,
    FileListResult,
    FileModuleAdminItem,
    FileModuleDefinition,
    FileModuleOption,
    FileModuleSyncResult,
    FileModuleUpsertInput,
    FileRecordInput,
    FileUsageResult,
} from '@packages/contracts/file'
import { ServiceRequestError } from './response'
import type { ServiceFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    FILE_REFERENCED: 409,
    CONFLICT: 409,
    VALIDATION: 400,
}

/** 解包写 RPC 的 {ok,data|code,message} 结果，失败按业务码映射 HTTP 状态 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new ServiceRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

export interface ServiceRpc {
    fileList(tenantId: number, query: FileListInput): Promise<FileListResult>
    fileGet(tenantId: number, id: number): Promise<FileDetail | null>
    fileDelete(tenantId: number, id: number): Promise<{ id: number }>
    fileRecord(tenantId: number, payload: FileRecordInput & { uploaderId: string | null }): Promise<FileItem>
    fileUsage(tenantId: number): Promise<FileUsageResult>
    fileModuleList(tenantId: number): Promise<FileModuleOption[]>
    fileModuleAdminList(tenantId: number): Promise<FileModuleAdminItem[]>
    fileModuleUpsert(tenantId: number, payload: FileModuleUpsertInput): Promise<FileModuleAdminItem>
    fileModuleDelete(tenantId: number, key: string): Promise<{ key: string }>
    fileModuleSync(tenantId: number, modules: readonly FileModuleDefinition[]): Promise<FileModuleSyncResult>
}

/** 构造基于 CloudBaseApp GATEWAY 接入的文件 RPC 客户端 */
export function createCloudBaseRpc(config: ServiceFunctionConfig): ServiceRpc {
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
        let response: { data?: unknown; error?: { message?: string; code?: string } | null } | null | undefined
        try {
            response = await getRdb().rpc<unknown>(fn, args)
        } catch (error) {
            console.info(
                JSON.stringify({
                    '[service][RPC异常]': fn,
                    message: error instanceof Error ? error.message.slice(0, 300) : '未知异常',
                }),
            )
            throw error
        }
        const failure = response?.error ?? null
        if (failure !== null) {
            const message =
                typeof failure.message === 'string' && failure.message.length > 0
                    ? failure.message
                    : `RPC ${fn} 调用失败`
            console.info(
                JSON.stringify({
                    '[service][RPC失败]': fn,
                    code: failure.code ?? 'UNKNOWN',
                    message: message.slice(0, 300),
                }),
            )
            throw new Error(message)
        }
        return response?.data ?? null
    }
    const read = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as T
    }
    // 云托管 RDB 对 SQL NULL 的 jsonb 响应会落成空对象或空数组，统一归一为 null
    const readNullable = async <T>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
        const value = await call(fn, args)
        const item = Array.isArray(value) ? (value[0] ?? null) : value
        if (item === null || item === undefined) return null
        if (typeof item === 'object') {
            return Object.keys(item).length > 0 ? (item as T) : null
        }
        console.info(
            JSON.stringify({
                '[service][RPC结果异常]': fn,
                valueType: typeof item,
                preview: String(item).slice(0, 80),
            }),
        )
        return null
    }
    const write = async <T>(fn: string, args: Record<string, unknown>): Promise<T> =>
        expectWrite<T>(await call(fn, args))
    return {
        fileList: (tenantId, query) => read('file_list', { p_tenant_id: tenantId, p_query: query }),
        fileGet: (tenantId, id) => readNullable('file_get', { p_tenant_id: tenantId, p_file_id: id }),
        fileDelete: (tenantId, id) => write('file_delete', { p_tenant_id: tenantId, p_file_id: id }),
        fileRecord: (tenantId, payload) => write('file_record', { p_tenant_id: tenantId, p_payload: payload }),
        fileUsage: (tenantId) => read('file_usage', { p_tenant_id: tenantId }),
        fileModuleList: (tenantId) => read('file_module_list', { p_tenant_id: tenantId }),
        fileModuleAdminList: (tenantId) => read('file_module_admin_list', { p_tenant_id: tenantId }),
        fileModuleUpsert: (tenantId, payload) => write('file_module_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        fileModuleDelete: (tenantId, key) => write('file_module_delete', { p_tenant_id: tenantId, p_key: key }),
        fileModuleSync: (tenantId, modules) =>
            write('file_module_sync', { p_tenant_id: tenantId, p_modules: modules }),
    }
}
