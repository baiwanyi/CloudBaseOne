/**
 * 商城模块声明：启用后在后台注册商城配置页面，页面由约定式扫描自动发现。
 * 复用约定：模块声明经 defineModule 校验名称，菜单分组与 seeds/0014_mall_menu_seed.sql 一致。
 * 关键约束：模块名 mall 与目录名一致；页面权限码取 product:read（写操作按能力再校验）。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'mall',
    group: { key: 'mall', title: '商城', order: 53 },
} satisfies ModuleDefinition)
