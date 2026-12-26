/**
 * 角色字典单元测试：校验 6 个固定角色编码、名称覆盖与编码判定。
 * 复用约定：直接调用 packages/shared-types/roles 导出的常量与判定函数。
 * 关键约束：角色编码唯一且与中文名称一一对应，非法字符串不得被判为合法角色。
 */
import { describe, expect, it } from 'vitest'
import { isRoleCode, ROLE_CODES, ROLE_NAMES } from '@packages/shared-types/roles'

describe('角色唯一字典', () => {
    it('固定 6 个角色且编码唯一', () => {
        expect(ROLE_CODES).toHaveLength(6)
        expect(new Set(ROLE_CODES).size).toBe(6)
    })

    it('每个角色编码都有中文名称', () => {
        for (const code of ROLE_CODES) {
            expect(ROLE_NAMES[code].length).toBeGreaterThan(0)
        }
    })

    it('编码判定拒绝非字典值', () => {
        expect(isRoleCode('platform_admin')).toBe(true)
        expect(isRoleCode('tenant_owner')).toBe(true)
        expect(isRoleCode('admin')).toBe(false)
        expect(isRoleCode('owner')).toBe(false)
        expect(isRoleCode('')).toBe(false)
        expect(isRoleCode(null)).toBe(false)
        expect(isRoleCode(1)).toBe(false)
    })
})
