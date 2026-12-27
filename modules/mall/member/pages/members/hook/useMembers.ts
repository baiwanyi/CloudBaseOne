/**
 * 会员页面组合器：透传查询 Hook 结果作为页面唯一数据入口。
 * 复用约定：仅调用 useMembersQuery 并显式声明返回类型。
 * 关键约束：本页只读，不提供会员写操作接口。
 */
'use client'

import { useMembersQuery } from './useMembersQuery'
import type { UseMembersQueryResult } from './useMembersQuery'

export const useMembers = (): UseMembersQueryResult => useMembersQuery()
