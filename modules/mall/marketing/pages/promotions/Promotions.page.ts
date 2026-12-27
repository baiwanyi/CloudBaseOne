/**
 * 营销活动页路由元数据：约定式扫描按目录推导为 /marketing/promotions。
 * 复用约定：进入权限取 MarketingPermission.READ，写操作由后端 promotion:manage 守卫校验；分组与营销模块一致。
 * 关键约束：无 promotion:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { MarketingPermission } from '../../../../../cloudfunctions/marketing/marketing.contracts'

export default {
    title: '营销活动',
    group: 'marketing',
    permission: MarketingPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
