/**
 * 基座权限矩阵单元测试：校验基座权限码唯一、6 角色基础矩阵覆盖与角色边界。
 * 复用约定：直接读取 contracts/permission 与 shared-types/roles 导出，基座仓不加载业务权限扩展。
 * 关键约束：权限码统一 {module}:{action}；基座默认矩阵只含基座权限，业务权限由业务项目扩展并另行验证。
 */
import { describe, expect, it } from 'vitest'
import {
    ALL_PERMISSIONS,
    getRolePermissions,
    PermissionCode,
    ROLE_PERMISSION_MATRIX,
} from '@packages/contracts/permission'
import { ROLE_CODES } from '@packages/shared-types/roles'

describe('权限矩阵', () => {
    it('基座权限码均为 {module}:{action} 且不重复', () => {
        expect(ALL_PERMISSIONS).toHaveLength(10)
        expect(new Set(ALL_PERMISSIONS).size).toBe(10)
        for (const permission of ALL_PERMISSIONS) {
            expect(permission).toMatch(/^[a-z]+:[a-z]+$/u)
        }
    })

    it('6 个角色都有矩阵且权限均属于权限字典', () => {
        expect(Object.keys(ROLE_PERMISSION_MATRIX).sort()).toEqual([...ROLE_CODES].sort())
        for (const role of ROLE_CODES) {
            for (const permission of getRolePermissions(role)) {
                expect(ALL_PERMISSIONS).toContain(permission)
            }
        }
        expect(getRolePermissions('platform_admin')).toHaveLength(ALL_PERMISSIONS.length)
        expect(getRolePermissions('tenant_owner')).toHaveLength(ALL_PERMISSIONS.length)
    })

    it('基座角色边界符合职责划分', () => {
        expect(getRolePermissions('support')).not.toContain(PermissionCode.CONFIG_MANAGE)
        expect(getRolePermissions('support')).toContain(PermissionCode.SYSTEM_LOG)
        expect(getRolePermissions('store_manager')).not.toContain(PermissionCode.SYSTEM_USER)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.FILE_MANAGE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.FILE_MANAGE)
        expect(getRolePermissions('tenant_owner')).toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('platform_admin')).toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('store_manager')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('finance')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.CONFIG_MANAGE)
    })
})
