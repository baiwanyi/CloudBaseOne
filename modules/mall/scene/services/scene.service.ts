/**
 * 场景值分销与接龙收款服务层：封装场景商品定价维护及商品只读选项。
 * 复用约定：业务端点经 /scene 前缀调用，商品选项经契约端点只读调用 /product，不 import 其他模块内部文件。
 * 关键约束：场景价覆盖 SKU 单价，所有写操作经会话 Cookie + CSRF。
 */
import { requestWithTenant } from '@apps/utils'
import type { SceneProductItem, SceneProductUpsertInput } from '../../../../cloudfunctions/scene/scene.contracts'
import { ProductEndpoint } from '../../../../cloudfunctions/product/product.contracts'

/** 写入端点通用返回：资源 ID */
export interface SceneIdResult {
    id: number
}

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/scene', path, Object.fromEntries(Object.entries(body)))
}

export const sceneService = {
    listSceneProducts: async (sceneId?: number | null): Promise<SceneProductItem[]> => {
        const result = await call<{ items: SceneProductItem[] }>('/products/list', {
            ...(sceneId === undefined || sceneId === null ? {} : { sceneId }),
        })
        return result.items
    },
    upsertSceneProduct: (input: SceneProductUpsertInput): Promise<SceneIdResult> => call('/products/upsert', input),
    deleteSceneProduct: (id: number): Promise<SceneIdResult> => call('/products/delete', { id }),
    listProductOptions: async (): Promise<Array<{ id: number; title: string; code: string | null }>> => {
        const result = await requestWithTenant<{ items: Array<{ id: number; title: string; code: string | null }> }>(
            '/product',
            ProductEndpoint.PRODUCTS_LIST,
            { page: 1, pageSize: 100 },
        )
        return result.items
    },
}
