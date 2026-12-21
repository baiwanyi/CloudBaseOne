/**
 * 内容管理扩展模块：提供内容列表的查看入口与内容管理菜单分组。
 * 复用约定：通过 defineModule 声明分组，页面由 pages 目录约定式扫描接入。
 * 关键约束：模块名与 apps/src/config/cloudbaseone.config.ts 的启用列表一致；页面级权限由同名 .page.ts 声明。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'content',
    group: { key: 'content', title: '内容管理', order: 20 },
} satisfies ModuleDefinition)
