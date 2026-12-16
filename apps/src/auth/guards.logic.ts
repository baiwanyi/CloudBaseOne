/**
 * 守卫判定纯逻辑：根据会话探测结果与权限键决定放行、登录重定向或越权。
 * 复用约定：guards.ts 负责 IO 与 redirect，本模块只做无副作用判定，便于单元测试。
 * 关键约束：未认证优先于权限判定；持有目标权限或通配符均视为授权。
 */

/** 守卫判定结果 */
export type GuardDecision = 'allow' | 'login' | 'forbidden'

/** 根据权限键判断是否有权访问：精确匹配或持有通配符 */
export function hasPermission(permissionKeys: readonly string[], required: string): boolean {
    if (permissionKeys.includes('*')) return true
    return permissionKeys.includes(required)
}

/** 判定守卫结果：先认证后授权，未认证一律 login */
export function decideGuard(isAuthenticated: boolean, permissionKeys: readonly string[], required: string | null): GuardDecision {
    if (!isAuthenticated) return 'login'
    if (required === null || required.length === 0) return 'allow'
    return hasPermission(permissionKeys, required) ? 'allow' : 'forbidden'
}
