/**
 * 仪表盘首页元数据：声明标题与菜单分组。
 * 复用约定：由约定式扫描器同步加载，组件文件保持懒加载。
 * 关键约束：文件名须与页面组件同名并加 .page 后缀，缺失会导致启动期抛错。
 */
import type { PageMeta } from '@packages/register/types'

export default {
    title: '仪表盘',
    path: '/',
    group: 'overview',
    isMenu: true,
} satisfies PageMeta
