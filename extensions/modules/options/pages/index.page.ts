/**
 * 系统配置页元数据：声明标题、路径与菜单分组。
 * 复用约定：由约定式扫描器同步加载，组件文件保持懒加载；首期不填 permission，待鉴权就绪后启用。
 * 关键约束：文件名须与页面组件同名并加 .page 后缀，缺失会导致启动期抛错。
 */
import type { PageMeta } from '@packages/register/types'

export default {
    title: '系统配置',
    path: '/options',
    group: 'system',
    isMenu: true,
} satisfies PageMeta
