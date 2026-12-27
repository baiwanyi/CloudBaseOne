/**
 * 优惠券管理页路由元数据：约定式扫描按目录推导为 /member/coupons。
 * 复用约定：进入权限取 CouponPermission.READ，写操作由后端 coupon:manage 守卫校验；分组与会员模块一致。
 * 关键约束：无 coupon:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { CouponPermission } from '../../../../../cloudfunctions/member/member.contracts'

export default {
    title: '优惠券管理',
    group: 'member',
    permission: CouponPermission.READ,
    menuOrder: 20,
    isMenu: true,
} satisfies PageMeta
