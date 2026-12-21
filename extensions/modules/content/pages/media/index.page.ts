/**
 * 媒体库页面元数据：声明路径、内容管理分组与访问权限码。
 * 复用约定：由约定式扫描器同步加载，权限码与内容云函数管理端点一致。
 * 关键约束：文件名须与页面组件同名并加 .page 后缀，缺失会导致启动期抛错。
 */
import { PermissionCode } from '@packages/contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '媒体库',
    path: '/content/media',
    group: 'content',
    permission: PermissionCode.CONTENT_READ,
    isMenu: true,
    menuOrder: 10,
} satisfies PageMeta
