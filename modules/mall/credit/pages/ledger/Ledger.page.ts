/**
 * 积分明细页路由元数据：约定式扫描按目录推导为 /credit/ledger。
 * 复用约定：进入权限取 CreditPermission.READ，分组与积分模块声明一致。
 * 关键约束：无 credit:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { CreditPermission } from '../../../../../cloudfunctions/credit/credit.contracts'

export default {
    title: '积分明细',
    group: 'credit',
    permission: CreditPermission.READ,
    menuOrder: 20,
    isMenu: true,
} satisfies PageMeta
