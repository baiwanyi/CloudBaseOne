/**
 * 系统配置扩展模块：提供站点公开配置的查看入口与菜单分组。
 * 复用约定：通过 defineModule 声明分组，页面由 pages 目录约定式扫描接入。
 * 关键约束：模块名与 apps/src/config/react-one.config.ts 的启用列表一致；首期不声明 permission，待鉴权链路就绪后补。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'options',
    group: { key: 'system', title: '系统管理', order: 30 },
} satisfies ModuleDefinition)
