/**
 * 会员管理页路由元数据：路径由约定式扫描按目录推导为 /member/members。
 * 复用约定：权限码取本模块 member.contracts.ts，分组与会员域一致。
 * 关键约束：无 member:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { MemberPermission } from '../../../../../cloudfunctions/member/member.contracts'

export default {
    title: '会员管理',
    group: 'member',
    permission: MemberPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
