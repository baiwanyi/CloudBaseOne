/**
 * 场景值分销与接龙收款模块声明：启用后在后台注册场景与接龙菜单分组。
 * 复用约定：模块名 scene 与目录名一致，菜单分组与 seeds/0004_scene_menu_seed.sql 一致。
 * 关键约束：写操作由后端 scene:update 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'scene',
    group: { key: 'scene', title: '场景与接龙', order: 35 },
} satisfies ModuleDefinition)
