/**
 * 基座默认权限扩展桩：基座仓与纯基座构建不加载业务权限码，业务项目通过 @business-permission 解析到业务扩展文件。
 * 复用约定：与业务项目 modules/mall/shared/cloudbase/permission-business.ts 导出同名常量，由 contracts/permission 合并。
 * 关键约束：仅导出空码表与空角色增量，不定义任何业务权限码；业务项目由条件解析覆盖本文件，禁止在基座写业务扩展。
 */
import type { RoleCode } from '@packages/shared-types/roles'

export const BUSINESS_PERMISSION_CODE = {} as const

export const BUSINESS_ROLE_PERMISSION_ADDITIONS: Partial<Record<RoleCode, readonly never[]>> = {}
