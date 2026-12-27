/**
 * 物流账号页路由元数据：路径由约定式扫描按目录推导为 /logistics/accounts。
 * 复用约定：权限码取 logistics.contracts.ts，分组与物流域一致。
 * 关键约束：无 logistics:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { LogisticsPermission } from '../../../../../cloudfunctions/logistics/logistics.contracts'

export default {
    title: '物流账号',
    group: 'logistics',
    permission: LogisticsPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
