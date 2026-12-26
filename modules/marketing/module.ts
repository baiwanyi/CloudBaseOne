/**
 * 营销模块声明：启用后在后台注册营销菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 marketing 与目录名一致，菜单分组与 seeds/0009_promotion_menu_seed.sql 一致。
 * 关键约束：营销写操作由后端 promotion:manage 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'marketing',
    group: { key: 'marketing', title: '营销', order: 54 },
} satisfies ModuleDefinition)
