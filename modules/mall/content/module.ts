/**
 * 内容审核模块声明：启用后在后台注册内容审核菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 content 与目录名一致，菜单分组与 seeds/0001_moderation_menu_seed.sql 一致。
 * 关键约束：审核写操作由后端 content:update 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'content',
    group: { key: 'moderation', title: '内容审核', order: 55 },
} satisfies ModuleDefinition)
