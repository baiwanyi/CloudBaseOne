/**
 * 商品编辑路由页：从 publicId 读取商品不可变 UUID 并委托共享编辑视图。
 * 复用约定：路由路径由同名元数据声明为 /product/item/:publicId，表单与查询逻辑集中在 ProductEditorView。
 * 关键约束：publicId 须为非空 UUID 且不为 create 保留字，非法参数不进入编辑表单并提示返回列表。
 */
'use client'

import { useNavigate, useParams } from 'react-router'
import { AppContent, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { ProductEditorView } from './layout/ProductEditorView'
import type { ReactElement } from 'react'

export default function ProductEditorPage(): ReactElement {
    const { publicId } = useParams<{ publicId: string }>()
    const navigate = useNavigate()
    const isValidId = publicId !== undefined && publicId.length > 0 && publicId !== 'create'

    if (!isValidId) {
        return (
            <AppPage>
                <AppHeader>
                    <AppTitle>编辑商品</AppTitle>
                </AppHeader>
                <AppContent>
                    <p className="text-sm text-muted-foreground">商品不存在或路由参数不合法，请返回列表重试。</p>
                    <Button variant="outline" className="mt-4" onClick={() => navigate('/products')}>
                        返回列表
                    </Button>
                </AppContent>
            </AppPage>
        )
    }

    return <ProductEditorView routeTarget={publicId} />
}
