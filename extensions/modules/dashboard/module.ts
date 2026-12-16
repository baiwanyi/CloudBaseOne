/**
 * 仪表盘扩展模块：提供框架首页与默认菜单分组。
 * 复用约定：通过 defineModule 声明分组，页面由 pages 目录约定式扫描接入。
 * 关键约束：模块名与配置中的启用列表一致，重复声明会在启动期抛错。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'dashboard',
    group: { key: 'overview', title: '概览', order: 10 },
} satisfies ModuleDefinition)
