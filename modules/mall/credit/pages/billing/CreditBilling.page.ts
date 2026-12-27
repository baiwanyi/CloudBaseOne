/**
 * 积分计费页路由元数据：路径由约定式扫描按目录推导为 /credit/billing。
 * 复用约定：权限码取 credit.contracts.ts，分组与积分模块声明一致。
 * 关键约束：无 credit:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { CreditPermission } from '../../../../../cloudfunctions/credit/credit.contracts'

export default {
    title: '积分计费',
    group: 'credit',
    permission: CreditPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
