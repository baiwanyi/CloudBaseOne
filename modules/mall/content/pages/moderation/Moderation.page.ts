/**
 * 内容审核页路由元数据：约定式扫描按目录推导为 /content/moderation。
 * 复用约定：进入权限取 CONTENT_READ，审核与告警处理由后端 content:update 守卫校验；分组与模块声明一致。
 * 关键约束：无 content:read 权限的会话访问由权限守卫拦截。
 */
import { PermissionCode } from '@packages/contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '敏感词与风控',
    group: 'moderation',
    permission: PermissionCode.CONTENT_READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
