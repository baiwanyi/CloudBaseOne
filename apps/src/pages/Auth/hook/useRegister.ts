/**
 * 注册页面组合器：合并表单状态与写操作接口，作为注册页唯一数据入口。
 * 复用约定：仅调用 useRegisterQuery 与 useRegisterMutations，由组合器注入表单状态，不新增业务逻辑。
 * 关键约束：返回类型由子 Hook 结果类型组合而成，避免重复维护字段。
 */
'use client'

import { useRegisterMutations } from './useRegisterMutations'
import { useRegisterQuery } from './useRegisterQuery'
import type { UseRegisterMutationsResult } from './useRegisterMutations'
import type { UseRegisterQueryResult } from './useRegisterQuery'

export type UseRegisterResult = UseRegisterQueryResult & UseRegisterMutationsResult

export const useRegister = (): UseRegisterResult => {
    const query = useRegisterQuery()
    const mutations = useRegisterMutations(query)

    return { ...query, ...mutations }
}
