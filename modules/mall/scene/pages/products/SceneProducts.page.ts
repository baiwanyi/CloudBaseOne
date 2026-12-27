/**
 * 场景商品定价页路由元数据：路径由约定式扫描按目录推导为 /scene/products。
 * 复用约定：权限码取本模块 scene.contracts.ts，分组与 seeds/0004_scene_menu_seed.sql 一致。
 * 关键约束：无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ScenePermission } from '../../../../../cloudfunctions/scene/scene.contracts'

export default {
    title: '场景商品定价',
    group: 'scene',
    permission: ScenePermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
