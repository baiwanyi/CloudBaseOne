/**
 * 通知模板页路由元数据：路径由约定式扫描按目录推导为 /notify/templates。
 * 复用约定：权限码取 notify.contracts.ts，分组与通知域一致。
 * 关键约束：无 notify:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { NotifyPermission } from '../../../../../cloudfunctions/service/notify.contracts'

export default {
    title: '通知模板',
    group: 'notify',
    permission: NotifyPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
