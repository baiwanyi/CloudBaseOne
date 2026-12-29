/**
 * 文件管理页组合器：合并查询与写操作接口，并协调删除后的分页回退。
 * 复用约定：仅调用 useFilesQuery 与 useFilesMutations，返回类型由子 Hook 结果类型组合；页面入口只依赖本组合器。
 * 关键约束：删除当前详情文件后同步关闭详情弹窗；删除最后一页唯一文件成功后回退页码；子 Hook 之间不互相导入。
 */
'use client'

import { useFilesMutations, type UseFilesMutationsResult } from './useFilesMutations'
import { useFilesQuery, type UseFilesQueryResult } from './useFilesQuery'

export type UseFilesResult = UseFilesQueryResult &
    Omit<UseFilesMutationsResult, 'handleRemoveFile'> & {
        handleRemoveFile: (id: number) => Promise<void>
    }

export const useFiles = (): UseFilesResult => {
    const query = useFilesQuery()
    const mutations = useFilesMutations()

    const handleRemoveFile = async (id: number): Promise<void> => {
        const isRemoved = await mutations.handleRemoveFile(id)
        if (!isRemoved) return
        if (query.isDetailOpen && query.detail?.id === id) {
            query.closeDetail()
        }
        if (query.items.length === 1 && query.page > 1) {
            query.setPage(query.page - 1)
        }
    }

    return { ...query, ...mutations, handleRemoveFile }
}
