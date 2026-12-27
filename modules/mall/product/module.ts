/**
 * 商品自定义模块声明：启用后在后台注册商品域菜单分组，页面由约定式扫描与补充路由共同注册。
 * 复用约定：模块声明经 defineModule 校验名称，菜单与页面权限码统一取 product.contracts.ts；售后模板复用内容管理页。
 * 关键约束：模块名 product 与目录名一致；启停由 cloudbaseone.config.ts 的 enabledModules 决定。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'
import { ProductPermission } from '../../../cloudfunctions/product/product.contracts'

export default defineModule({
    name: 'product',
    group: { key: 'product', title: '商品', order: 25 },
    routes: [
        {
            path: '/product/aftersale-templates',
            title: '售后模板',
            permission: ProductPermission.READ,
            component: () => import('@apps/pages/Content/ContentPage'),
        },
    ],
} satisfies ModuleDefinition)
