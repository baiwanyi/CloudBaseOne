/**
 * 商品自定义模块声明：启用后在后台注册商品域菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块声明经 defineModule 校验名称，菜单与页面权限码统一取 @packages/contracts。
 * 关键约束：模块名 product 与目录名一致；启停由 cloudbaseone.config.ts 的 enabledModules 决定。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'product',
    group: { key: 'product', title: '商品', order: 25 },
} satisfies ModuleDefinition)
