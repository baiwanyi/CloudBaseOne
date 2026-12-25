/**
 * 权限码契约：集中声明 Auth 与 Options 模块使用的权限码常量。
 * 复用约定：前端菜单过滤与服务端 AuthGuard 均从此处取用，禁止各自内联字符串。
 * 关键约束：权限码稳定键使用冒号分隔的 <域>:<动作>，一经下发不得随意改名。
 */

/** 系统配置与内容管理权限码 */
export const PermissionCode = {
    OPTIONS_READ: 'options:read',
    OPTIONS_UPDATE: 'options:update',
    CONTENT_READ: 'content:read',
    CONTENT_UPDATE: 'content:update',
    SITE_READ: 'site:read',
    SITE_UPDATE: 'site:update',
    LOGS_READ: 'log:read',
    USER_MANAGE: 'user:manage',
} as const

export type PermissionCodeValue = (typeof PermissionCode)[keyof typeof PermissionCode]
