/**
 * 运维快照前端服务：快照列表、详情、创建与删除。
 * 复用约定：经统一请求内核访问 /system/snapshots 并解析 V4 包络，Bearer 令牌由请求层注入；DTO 取自 @packages/contracts。
 * 关键约束：仅经 snapshot:manage 权限端点取数，前端不接触快照文件对象与加密密钥。
 */
import { buildQuery, request, type QueryEntry } from '@apps/utils'
import type {
    DataSnapshotDto,
    SnapshotCreateInput,
    SnapshotDeleteResult,
    SnapshotListResult,
    SnapshotStatus,
    SnapshotType,
} from '@packages/contracts'

export interface SnapshotListInput {
    readonly type?: SnapshotType
    readonly status?: SnapshotStatus
    readonly page?: number
    readonly pageSize?: number
}

function toQueryEntries(input: SnapshotListInput): QueryEntry[] {
    return [
        ['type', input.type],
        ['status', input.status],
        ['page', input.page],
        ['pageSize', input.pageSize],
    ]
}

export const snapshotService = {
    list: (input: SnapshotListInput, signal?: AbortSignal): Promise<SnapshotListResult> =>
        request<SnapshotListResult>(`/system/snapshots${buildQuery(toQueryEntries(input))}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
        }),

    detail: (id: number, signal?: AbortSignal): Promise<DataSnapshotDto> =>
        request<DataSnapshotDto>(`/system/snapshots/${id}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
        }),

    create: (input: SnapshotCreateInput): Promise<DataSnapshotDto> =>
        request<DataSnapshotDto>('/system/snapshots', {
            method: 'POST',
            body: JSON.stringify(input),
        }),

    remove: (id: number): Promise<SnapshotDeleteResult> =>
        request<SnapshotDeleteResult>(`/system/snapshots/${id}`, { method: 'DELETE' }),
}
