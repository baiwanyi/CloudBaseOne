/**
 * 角色权限页面业务类型：集中只读角色矩阵行结构。
 * 复用约定：由 useRoles 与 layout/RolesTable 共同导入，避免子组件重复定义业务类型。
 * 关键约束：角色与权限码为平台固定字典，页面仅展示不提供写入操作。
 */
'use client'

/** 角色矩阵行：角色标识、展示名与权限码列表 */
export interface RoleMatrixRow {
    readonly key: string
    readonly name: string
    readonly permissions: readonly string[]
}
