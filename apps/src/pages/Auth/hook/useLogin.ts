/**
 * 登录页面组合器：合并表单状态与写操作接口，作为登录页唯一数据入口。
 * 复用约定：仅调用 useLoginQuery 与 useLoginMutations，由组合器注入表单状态，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useLoginMutations } from './useLoginMutations'
import { useLoginQuery } from './useLoginQuery'
import type { UseLoginMutationsResult } from './useLoginMutations'
import type { UseLoginQueryResult } from './useLoginQuery'

export type UseLoginResult = UseLoginQueryResult & UseLoginMutationsResult

export const useLogin = (): UseLoginResult => {
    const query = useLoginQuery()
    const mutations = useLoginMutations(query)

    return { ...query, ...mutations }
}
