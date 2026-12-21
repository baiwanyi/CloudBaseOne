/**
 * 内容管理页元数据：声明标题、路径、菜单分组与访问权限码。
 * 复用约定：由约定式扫描器同步加载，组件文件保持懒加载；权限码与后端 admin 端点一致。
 * 关键约束：文件名须与页面组件同名并加 .page 后缀，缺失会导致启动期抛错。
 */
import { PermissionCode } from '@packages/contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '内容管理',
    path: '/content',
    group: 'content',
    permission: PermissionCode.CONTENT_READ,
    isMenu: true,
} satisfies PageMeta
