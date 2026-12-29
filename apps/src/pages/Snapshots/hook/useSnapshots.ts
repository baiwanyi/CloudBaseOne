/**
 * 数据快照页面组合器：合并只读查询与写操作接口，作为页面唯一数据入口。
 * 复用约定：仅调用 useSnapshotsQuery 与 useSnapshotsMutations，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useSnapshotsMutations } from './useSnapshotsMutations'
import { useSnapshotsQuery } from './useSnapshotsQuery'
import type { UseSnapshotsMutationsResult } from './useSnapshotsMutations'
import type { UseSnapshotsQueryResult } from './useSnapshotsQuery'

export type UseSnapshotsResult = UseSnapshotsQueryResult & UseSnapshotsMutationsResult

export const useSnapshots = (): UseSnapshotsResult => {
    const query = useSnapshotsQuery()
    const mutations = useSnapshotsMutations()

    return { ...query, ...mutations }
}
