/**
 * 文件管理页路由元数据：路径由约定式扫描按目录推导为 /file/files。
 * 复用约定：权限码取 file.contracts.ts，分组与文件域一致。
 * 关键约束：无 file:manage 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { FilePermission } from '../../file.contracts'

export default {
    title: '文件管理',
    group: 'file',
    permission: FilePermission.MANAGE,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
