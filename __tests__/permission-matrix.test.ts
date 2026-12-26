/**
 * 权限矩阵单元测试：校验 35 个权限码唯一、6 角色矩阵覆盖与角色边界。
 * 复用约定：直接读取 contracts/permission 与 shared-types/roles 导出，不依赖数据库。
 * 关键约束：权限码统一 {module}:{action}；finance 不含 agent:update、cashier 不含商品写/配置、support 不含资金与配置。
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
    it('35 个权限码均为 {module}:{action} 且不重复', () => {
        expect(ALL_PERMISSIONS).toHaveLength(35)
        expect(new Set(ALL_PERMISSIONS).size).toBe(35)
        for (const permission of ALL_PERMISSIONS) {
            expect(permission).toMatch(/^[a-z]+:[a-z]+$/u)
        }
    })

    it('6 个角色都有矩阵且权限均属于权限字典', () => {
        expect(Object.keys(ROLE_PERMISSION_MATRIX).sort()).toEqual([...ROLE_CODES].sort())
        for (const role of ROLE_CODES) {
            const permissions = getRolePermissions(role)
            expect(permissions.length).toBeGreaterThan(0)
            for (const permission of permissions) {
                expect(ALL_PERMISSIONS).toContain(permission)
            }
        }
        expect(getRolePermissions('platform_admin')).toHaveLength(ALL_PERMISSIONS.length)
        expect(getRolePermissions('tenant_owner')).toHaveLength(ALL_PERMISSIONS.length)
    })

    it('角色边界符合总体架构职责划分', () => {
        expect(getRolePermissions('finance')).not.toContain(PermissionCode.AGENT_UPDATE)
        expect(getRolePermissions('finance')).toContain(PermissionCode.PAYMENT_UPDATE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.PRODUCT_UPDATE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.CONFIG_MANAGE)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.PAYMENT_READ)
        expect(getRolePermissions('support')).toContain(PermissionCode.SYSTEM_LOG)
        expect(getRolePermissions('store_manager')).not.toContain(PermissionCode.SYSTEM_USER)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.PRODUCT_UPDATE)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.MEMBER_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.MEMBER_UPDATE)
        expect(getRolePermissions('support')).toContain(PermissionCode.MEMBER_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.MEMBER_UPDATE)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.MEMBER_UPDATE)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.STOCK_UPDATE)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.STOCK_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.STOCK_UPDATE)
        expect(getRolePermissions('finance')).toContain(PermissionCode.STOCK_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.STOCK_READ)
        expect(getRolePermissions('support')).toContain(PermissionCode.NOTIFY_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.NOTIFY_UPDATE)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.NOTIFY_UPDATE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.NOTIFY_READ)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.LOGISTICS_READ)
        expect(getRolePermissions('support')).toContain(PermissionCode.LOGISTICS_READ)
        expect(getRolePermissions('finance')).toContain(PermissionCode.LOGISTICS_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.LOGISTICS_UPDATE)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.FILE_MANAGE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.FILE_MANAGE)
        expect(getRolePermissions('tenant_owner')).toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('platform_admin')).toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('store_manager')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('finance')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.SNAPSHOT_MANAGE)
        expect(getRolePermissions('tenant_owner')).toContain(PermissionCode.CREDIT_MANAGE)
        expect(getRolePermissions('finance')).toContain(PermissionCode.CREDIT_READ)
        expect(getRolePermissions('finance')).toContain(PermissionCode.CREDIT_MANAGE)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.CREDIT_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.CREDIT_MANAGE)
        expect(getRolePermissions('support')).toContain(PermissionCode.CREDIT_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.CREDIT_MANAGE)
        expect(getRolePermissions('store_manager')).not.toContain(PermissionCode.CREDIT_READ)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.COUPON_MANAGE)
        expect(getRolePermissions('tenant_owner')).toContain(PermissionCode.COUPON_MANAGE)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.COUPON_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.COUPON_MANAGE)
        expect(getRolePermissions('finance')).toContain(PermissionCode.COUPON_READ)
        expect(getRolePermissions('finance')).not.toContain(PermissionCode.COUPON_MANAGE)
        expect(getRolePermissions('support')).toContain(PermissionCode.COUPON_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.COUPON_MANAGE)
        expect(getRolePermissions('store_manager')).toContain(PermissionCode.PROMOTION_MANAGE)
        expect(getRolePermissions('tenant_owner')).toContain(PermissionCode.PROMOTION_MANAGE)
        expect(getRolePermissions('cashier')).toContain(PermissionCode.PROMOTION_READ)
        expect(getRolePermissions('cashier')).not.toContain(PermissionCode.PROMOTION_MANAGE)
        expect(getRolePermissions('finance')).toContain(PermissionCode.PROMOTION_READ)
        expect(getRolePermissions('finance')).not.toContain(PermissionCode.PROMOTION_MANAGE)
        expect(getRolePermissions('support')).toContain(PermissionCode.PROMOTION_READ)
        expect(getRolePermissions('support')).not.toContain(PermissionCode.PROMOTION_MANAGE)
        for (const role of ROLE_CODES) {
            expect(getRolePermissions(role)).toContain(PermissionCode.DASHBOARD_READ)
        }
    })
})
