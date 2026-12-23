/**
 * 守卫判定纯逻辑：根据会话探测结果与权限键决定放行、登录重定向或越权。
 * 复用约定：guards.ts 负责 IO 与 redirect，本模块只做无副作用判定，便于单元测试。
 * 关键约束：未认证优先于权限判定；权限码精确匹配，与服务端会话权限判定口径一致，不识别通配符。
 */

/** 守卫判定结果 */
export type GuardDecision = 'allow' | 'login' | 'forbidden'

/** 根据权限键判断是否有权访问：精确匹配权限码 */
export function hasPermission(permissionKeys: readonly string[], required: string): boolean {
    return permissionKeys.includes(required)
}

/** 判定守卫结果：先认证后授权，未认证一律 login */
export function decideGuard(isAuthenticated: boolean, permissionKeys: readonly string[], required: string | null): GuardDecision {
    if (!isAuthenticated) return 'login'
    if (required === null || required.length === 0) return 'allow'
    return hasPermission(permissionKeys, required) ? 'allow' : 'forbidden'
}
