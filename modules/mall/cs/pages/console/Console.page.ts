/**
 * 客服控制台页路由元数据：约定式扫描按目录推导为 /cs/console。
 * 复用约定：进入权限取 NotifyPermission.READ，分组与客服模块声明一致。
 * 关键约束：无 notify:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { NotifyPermission } from '../../../../../cloudfunctions/service/notify.contracts'

export default {
    title: '客服题库与会话',
    group: 'cs',
    permission: NotifyPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
