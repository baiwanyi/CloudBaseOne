/**
 * 场景值分销与接龙收款契约：声明场景商品定价的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /scene 网关前缀；由 cloudfunctions/scene 与 modules/mall/scene 共用。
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
    priceCents: number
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
    priceCents: number
    isRecommend?: boolean
    recommendSort?: number
    stock?: number
}

/** 对外公开只读端点：供小程序查询场景商品与场景价 */
export const ScenePublicEndpoint = {
    PRODUCTS_LIST: '/scene/public/products/list',
    PRODUCT_RESOLVE: '/scene/public/products/resolve',
    CODE_RESOLVE: '/scene/public/code/resolve',
} as const

/** 公开场景商品项 */
export interface PublicSceneProductItem {
    spuId: number
    spuTitle: string
    spuCode: string | null
    priceCents: number
    suggestPriceCents: number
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
    priceCents: number
    stock: number
    soldCount: number
}

/** 场景短码长度：全局唯一 6 位 */
export const SCENE_CODE_LENGTH = 6

/** 场景码业务类型集合：商户主页、客户专属报价、代理商、收款接龙与小程序商城 */
export const SCENE_CODE_TYPES = [
    'MERCHANT_HOME',
    'CUSTOMER_QUOTE',
    'AGENT_SCENE',
    'COLLECTION',
    'MALL',
] as const

/** 场景短码类型 */
export type SceneCodeType = (typeof SCENE_CODE_TYPES)[number]

/** 判断任意值是否为合法场景码业务类型 */
export function isSceneCodeType(value: unknown): value is SceneCodeType {
    return typeof value === 'string' && SCENE_CODE_TYPES.some((type) => type === value)
}

/** 场景短码解析结果：仅返回业务维度，不返回内部备注 */
export interface SceneCodeResolveResult {
    code: string
    codeType: SceneCodeType
    tenantId: number
    storeId: number | null
    bizId: number | null
}
