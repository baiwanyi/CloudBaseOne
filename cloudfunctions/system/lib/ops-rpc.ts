/**
 * 系统运维 RPC 端口：把 operation_log / log_export_audit / data_snapshot 的 PG 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB（GATEWAY 模式）调用 public 下 SECURITY DEFINER 函数，结果按 DTO 白名单收窄。
 * 关键约束：不拼接 SQL；RDB 将 SQL NULL 返回为空对象或空数组时按空结果归一；异常以 info 级摘要记录。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type {
    DataSnapshotDto,
    OperationLogDetailDto,
    OperationLogDto,
    SnapshotStatus,
    SnapshotType,
    SystemLogType,
} from '@packages/contracts'
import { SystemRequestError } from './response'
import type { SystemFunctionConfig } from './config'

export interface OperationLogQuery {
    readonly type?: SystemLogType
    readonly keyword?: string
    readonly ip?: string
    readonly userId?: string
    readonly fromTime?: number
    readonly toTime?: number
    readonly page: number
    readonly pageSize: number
}

export interface OperationLogListRpcResult {
    readonly total: number
    readonly page: number
    readonly pageSize: number
    readonly items: readonly OperationLogDto[]
}

export interface SnapshotQuery {
    readonly type?: SnapshotType
    readonly status?: SnapshotStatus
    readonly page: number
    readonly pageSize: number
}

export interface SnapshotCreatePayload {
    readonly type: SnapshotType
    readonly name: string
    readonly description: string | null
    readonly createdBy: string
}

export interface SnapshotListRpcResult {
    readonly total: number
    readonly page: number
    readonly pageSize: number
    readonly items: readonly DataSnapshotDto[]
}

export interface SnapshotDeleteRpcResult {
    readonly storageKey: string | null
    readonly alreadyDeleted: boolean
}

export interface SystemOpsRpc {
    operationLogList(tenantId: number, query: OperationLogQuery): Promise<OperationLogListRpcResult>
    operationLogGet(tenantId: number, id: number): Promise<OperationLogDetailDto | null>
    logExportAuditCreate(
        tenantId: number,
        operatorId: string,
        filter: Record<string, unknown>,
        rowCount: number,
    ): Promise<void>
    snapshotCreate(tenantId: number, payload: SnapshotCreatePayload): Promise<DataSnapshotDto>
    snapshotMark(
        tenantId: number,
        snapshotId: number,
        status: 'READY' | 'FAILED',
        storageKey: string | null,
        fileSizeBytes: number,
    ): Promise<DataSnapshotDto>
    snapshotList(tenantId: number, query: SnapshotQuery): Promise<SnapshotListRpcResult>
    snapshotGet(tenantId: number, snapshotId: number): Promise<DataSnapshotDto | null>
    snapshotDelete(tenantId: number, snapshotId: number): Promise<SnapshotDeleteRpcResult>
    snapshotExport(tenantId: number): Promise<Record<string, unknown>>
    snapshotRestore(
        tenantId: number,
        snapshotId: number,
        payload: Record<string, unknown>,
        allowedTables: readonly string[],
        operator: string,
    ): Promise<Record<string, unknown>>
}

function readString(raw: Record<string, unknown>, key: string): string {
    const value = raw[key]
    return typeof value === 'string' ? value : ''
}

function readOptionalString(raw: Record<string, unknown>, key: string): string | null {
    const value = raw[key]
    return typeof value === 'string' && value.length > 0 ? value : null
}

function readNumber(raw: Record<string, unknown>, key: string, fallback: number): number {
    const value = raw[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function isLogType(value: unknown): value is SystemLogType {
    return value === 'operation' || value === 'error' || value === 'security'
}

function toLogItem(raw: unknown): OperationLogDto | null {
    if (!isRecord(raw)) return null
    const id = readNumber(raw, 'id', 0)
    if (id <= 0) return null
    const type = raw['type']
    return {
        id,
        type: isLogType(type) ? type : 'operation',
        userId: readOptionalString(raw, 'userId'),
        userName: readOptionalString(raw, 'userName'),
        module: readString(raw, 'module'),
        action: readString(raw, 'action'),
        targetId: readOptionalString(raw, 'targetId'),
        apiMethod: readOptionalString(raw, 'apiMethod'),
        apiPath: readOptionalString(raw, 'apiPath'),
        pageUrl: readOptionalString(raw, 'pageUrl'),
        ip: readOptionalString(raw, 'ip'),
        message: readString(raw, 'message'),
        createdAt: readString(raw, 'createdAt'),
    }
}

function toLogDetail(raw: unknown): OperationLogDetailDto | null {
    const item = toLogItem(raw)
    if (item === null || !isRecord(raw)) return null
    return {
        ...item,
        beforeJson: isRecord(raw['beforeJson']) ? raw['beforeJson'] : null,
        afterJson: isRecord(raw['afterJson']) ? raw['afterJson'] : null,
    }
}

function isSnapshotType(value: unknown): value is SnapshotType {
    return value === 'MANUAL' || value === 'DAILY'
}

function isSnapshotStatus(value: unknown): value is SnapshotStatus {
    return value === 'CREATING' || value === 'READY' || value === 'FAILED' || value === 'DELETED'
}

function toSnapshot(raw: unknown): DataSnapshotDto | null {
    if (!isRecord(raw)) return null
    const id = readNumber(raw, 'id', 0)
    const type = raw['type']
    const status = raw['status']
    if (id <= 0 || !isSnapshotType(type) || !isSnapshotStatus(status)) return null
    return {
        id,
        type,
        status,
        name: readString(raw, 'name'),
        description: readOptionalString(raw, 'description'),
        storageKey: readOptionalString(raw, 'storageKey'),
        fileSizeBytes: readNumber(raw, 'fileSizeBytes', 0),
        expiredAt: readOptionalString(raw, 'expiredAt'),
        createdAt: readString(raw, 'createdAt'),
        createdBy: readOptionalString(raw, 'createdBy'),
    }
}

function snapshotFailure(data: unknown, fallbackMessage: string): SystemRequestError {
    const message =
        isRecord(data) && typeof data['message'] === 'string' && data['message'].length > 0
            ? data['message']
            : fallbackMessage
    const code = isRecord(data) ? data['code'] : undefined
    if (code === 'NOT_FOUND') return new SystemRequestError(404, 'NOT_FOUND', message)
    return new SystemRequestError(400, 'PARAMS_INVALID', message)
}

/** 把 SQL NULL 归一为 null：兼容 RDB 返回空对象 {} 或单元素数组 */
function nullResult(value: unknown): unknown {
    if (value === null || value === undefined) return null
    const first = Array.isArray(value) ? value[0] : value
    if (first === null || first === undefined) return null
    if (isRecord(first) && Object.keys(first).length === 0) return null
    return first
}

function unavailable(): never {
    throw new SystemRequestError(503, 'SERVICE_UNAVAILABLE', '日志服务暂不可用')
}

export function createSystemOpsRpc(config: SystemFunctionConfig): SystemOpsRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                ...(config.accessKey === null || config.accessKey === undefined
                    ? {}
                    : { accessKey: config.accessKey }),
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        let response: { data?: unknown; error?: { message?: string } | null } | null | undefined
        try {
            response = await getRdb().rpc<unknown>(fn, args)
        } catch (error) {
            console.info(
                JSON.stringify({
                    '[system][RPC异常]': fn,
                    message: error instanceof Error ? error.message.slice(0, 200) : '未知异常',
                }),
            )
            unavailable()
        }
        const failure = response?.error ?? null
        if (failure !== null) {
            console.info(
                JSON.stringify({
                    '[system][RPC失败]': fn,
                    message: typeof failure.message === 'string' ? failure.message.slice(0, 200) : '未知错误',
                }),
            )
            unavailable()
        }
        return response?.data ?? null
    }

    return {
        operationLogList: async (tenantId, query) => {
            const data = await call('operation_log_list', { p_tenant_id: tenantId, p_query: query })
            if (isRecord(data) && data['ok'] === false) {
                const message =
                    typeof data['message'] === 'string' && data['message'].length > 0
                        ? data['message']
                        : '日志查询参数不合法'
                throw new SystemRequestError(400, 'PARAMS_INVALID', message)
            }
            if (!isRecord(data) || !Array.isArray(data['items'])) unavailable()
            const items = data['items'].map(toLogItem).filter((item): item is OperationLogDto => item !== null)
            return {
                total: readNumber(data, 'total', 0),
                page: readNumber(data, 'page', query.page),
                pageSize: readNumber(data, 'pageSize', query.pageSize),
                items,
            }
        },
        operationLogGet: async (tenantId, id) => {
            const data = await call('operation_log_get', { p_tenant_id: tenantId, p_log_id: id })
            if (data === null || data === undefined) return null
            const value = Array.isArray(data) ? data[0] : data
            if (value === null || value === undefined) return null
            if (isRecord(value) && Object.keys(value).length === 0) return null
            const detail = toLogDetail(value)
            if (detail === null) unavailable()
            return detail
        },
        logExportAuditCreate: async (tenantId, operatorId, filter, rowCount) => {
            const data = await call('log_export_audit_create', {
                p_tenant_id: tenantId,
                p_operator_id: operatorId,
                p_filter: filter,
                p_row_count: rowCount,
            })
            if (!isRecord(data) || data['ok'] !== true) {
                const code = isRecord(data) ? data['code'] : undefined
                const message =
                    isRecord(data) && typeof data['message'] === 'string' ? data['message'] : '导出审计写入失败'
                if (code === 'VALIDATION') throw new SystemRequestError(400, 'PARAMS_INVALID', message)
                unavailable()
            }
        },
        snapshotCreate: async (tenantId, payload) => {
            const data = await call('data_snapshot_create', { p_tenant_id: tenantId, p_payload: payload })
            if (!isRecord(data) || data['ok'] !== true) throw snapshotFailure(data, '快照创建失败')
            const item = toSnapshot(data['item'])
            if (item === null) unavailable()
            return item
        },
        snapshotMark: async (tenantId, snapshotId, status, storageKey, fileSizeBytes) => {
            const data = await call('data_snapshot_mark', {
                p_tenant_id: tenantId,
                p_snapshot_id: snapshotId,
                p_status: status,
                p_storage_key: storageKey,
                p_file_size_bytes: fileSizeBytes,
            })
            if (!isRecord(data) || data['ok'] !== true) throw snapshotFailure(data, '快照状态更新失败')
            const item = toSnapshot(data['item'])
            if (item === null) unavailable()
            return item
        },
        snapshotList: async (tenantId, query) => {
            const data = nullResult(
                await call('data_snapshot_list', {
                    p_tenant_id: tenantId,
                    p_query: {
                        ...(query.type === undefined ? {} : { type: query.type }),
                        ...(query.status === undefined ? {} : { status: query.status }),
                        page: query.page,
                        pageSize: query.pageSize,
                    },
                }),
            )
            if (isRecord(data) && data['ok'] === false) throw snapshotFailure(data, '快照列表查询失败')
            if (!isRecord(data) || !Array.isArray(data['items'])) unavailable()
            const items = data['items'].map(toSnapshot).filter((item): item is DataSnapshotDto => item !== null)
            return {
                total: readNumber(data, 'total', 0),
                page: readNumber(data, 'page', query.page),
                pageSize: readNumber(data, 'pageSize', query.pageSize),
                items,
            }
        },
        snapshotGet: async (tenantId, snapshotId) => {
            const data = nullResult(
                await call('data_snapshot_get', { p_tenant_id: tenantId, p_snapshot_id: snapshotId }),
            )
            if (data === null) return null
            const item = toSnapshot(data)
            if (item === null) unavailable()
            return item
        },
        snapshotDelete: async (tenantId, snapshotId) => {
            const data = await call('data_snapshot_delete', { p_tenant_id: tenantId, p_snapshot_id: snapshotId })
            if (!isRecord(data) || data['ok'] !== true) throw snapshotFailure(data, '快照删除失败')
            return {
                storageKey: readOptionalString(data, 'storageKey'),
                alreadyDeleted: data['alreadyDeleted'] === true,
            }
        },
        snapshotExport: async (tenantId) => {
            const data = await call('ops_snapshot_export', { p_tenant_id: tenantId })
            if (!isRecord(data) || data['ok'] !== true) throw snapshotFailure(data, '快照数据导出失败')
            const exported = data['data']
            if (!isRecord(exported)) unavailable()
            return exported
        },
        snapshotRestore: async (tenantId, snapshotId, payload, allowedTables, operator) => {
            const data = await call('ops_snapshot_restore', {
                p_tenant_id: tenantId,
                p_snapshot_id: snapshotId,
                p_payload: payload,
                p_allowed_tables: [...allowedTables],
                p_operator: operator,
            })
            if (!isRecord(data) || data['ok'] !== true) throw snapshotFailure(data, '快照恢复失败')
            const restored = data['data']
            if (!isRecord(restored)) unavailable()
            return restored
        },
    }
}
