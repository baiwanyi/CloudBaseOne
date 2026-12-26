/**
 * 运维快照共享契约：数据快照 DTO、创建输入与删除/每日快照结果。
 * 复用约定：前后端均从 @packages/contracts 具名导入，字段与 data_snapshot RPC 返回一一对应。
 * 关键约束：DTO 为白名单视图，不暴露云存储桶地址或加密密钥；快照文件内容不下发到前端。
 */

export type SnapshotType = 'MANUAL' | 'DAILY'

export type SnapshotStatus = 'CREATING' | 'READY' | 'FAILED' | 'DELETED'

/** 数据快照元数据视图 */
export interface DataSnapshotDto {
    readonly id: number
    readonly type: SnapshotType
    readonly name: string
    readonly description: string | null
    readonly storageKey: string | null
    readonly fileSizeBytes: number
    readonly status: SnapshotStatus
    readonly expiredAt: string | null
    readonly createdAt: string
    readonly createdBy: string | null
}

export interface SnapshotListResult {
    readonly list: readonly DataSnapshotDto[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
}

export interface SnapshotCreateInput {
    readonly name: string
    readonly description?: string
}

export interface SnapshotDeleteResult {
    readonly deleted: boolean
    readonly alreadyDeleted: boolean
}

export interface SnapshotDailyResult {
    readonly created: number
    readonly failed: number
    /** 当日已存在 DAILY 快照时跳过创建 */
    readonly skipped: boolean
}
