/**
 * 场景值分销与接龙收款契约：声明场景商品定价的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /scene 网关前缀；由 cloudfunctions/scene 与 modules/scene 共用。
 * 关键约束：场景价覆盖 SKU 单价，独立库存与销量按场景维度统计。
 */

/** 场景值分销与接龙收款端点相对路径 */
export const SceneEndpoint = {
    PRODUCTS_LIST: '/scene/products/list',
    PRODUCTS_UPSERT: '/scene/products/upsert',
    PRODUCTS_DELETE: '/scene/products/delete',
} as const

/** 场景值分销与接龙收款权限码 */
export const ScenePermission = {
    READ: 'scene:read',
    UPDATE: 'scene:update',
} as const

export type SceneEndpointValue = (typeof SceneEndpoint)[keyof typeof SceneEndpoint]

/** 场景商品项 */
export interface SceneProductItem {
    id: number
    sceneId: number
    spuId: number
    spuTitle: string
    spuCode: string | null
    price: string
    isRecommend: boolean
    recommendSort: number
    stock: number
    soldCount: number
    createdAt: string
    updatedAt: string
}

/** 场景商品写入入参 */
export interface SceneProductUpsertInput {
    id?: number
    sceneId: number
    spuId: number
    price: number
    isRecommend?: boolean
    recommendSort?: number
    stock?: number
}

/** 对外公开只读端点：供小程序查询场景商品与场景价 */
export const ScenePublicEndpoint = {
    PRODUCTS_LIST: '/scene/public/products/list',
    PRODUCT_RESOLVE: '/scene/public/products/resolve',
} as const

/** 公开场景商品项 */
export interface PublicSceneProductItem {
    spuId: number
    spuTitle: string
    spuCode: string | null
    price: string
    suggestPrice: string
    cover: string | null
    isRecommend: boolean
    recommendSort: number
    stock: number
    soldCount: number
}

/** 场景价解析结果 */
export interface PublicScenePriceResult {
    spuId: number
    sceneId: number
    price: string
    stock: number
    soldCount: number
}
