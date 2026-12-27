/**
 * 商品新建路由页：委托共享编辑视图以新建态渲染商品表单。
 * 复用约定：路由路径由同名元数据声明为 /product/item/create，表单与查询逻辑复用 ProductEditorView。
 * 关键约束：保存或取消后返回 /products 列表；写权限由后端商品守卫独立校验。
 */
'use client'

import { ProductEditorView } from './layout/ProductEditorView'
import type { ReactElement } from 'react'

export default function ProductCreatePage(): ReactElement {
    return <ProductEditorView routeTarget="create" />
}
