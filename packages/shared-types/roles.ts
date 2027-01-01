/**
 * 角色唯一字典：声明基座 3 个固定角色的编码与中文名称。
 * 复用约定：tenant_users 与权限矩阵共用同一组角色编码，前后端统一从
 * @packages/shared-types/roles 引用，禁止在页面或云函数内联角色字符串。
 * 关键约束：角色为固定字典，不提供自定义角色增删；编码一经落库不得改名，
 * 增删角色须同步规划文档、数据库种子与全部权限校验。
 */

/** 固定角色编码：平台管理员、租户所有者与客服，共 3 个 */
export const ROLE_CODES = ['platform_admin', 'tenant_owner', 'support'] as const

/** 角色编码联合类型 */
export type RoleCode = (typeof ROLE_CODES)[number]

/** 角色中文名称字典：与编码一一对应 */
export const ROLE_NAMES: Readonly<Record<RoleCode, string>> = {
    platform_admin: '平台管理员',
    tenant_owner: '租户所有者',
    support: '客服',
}

/** 判断任意值是否为合法角色编码 */
export function isRoleCode(value: unknown): value is RoleCode {
    return typeof value === 'string' && ROLE_CODES.some((code) => code === value)
}
