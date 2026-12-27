/**
 * 场景商品定价页面类型：定义场景商品表单数据与默认值。
 * 复用约定：字段与契约 SceneProductUpsertInput 对齐，提交时空值转换在写操作 Hook 中完成。
 * 关键约束：表单内不保存记录 ID，编辑目标由弹窗状态单独管理。
 */

/** 场景商品表单数据 */
export interface SceneProductFormData {
    sceneId: number | null
    spuId: number | null
    price: string
    isRecommend: boolean
    recommendSort: number
    stock: number
}

/** 场景商品表单默认值 */
export const INITIAL_SCENE_PRODUCT_FORM: SceneProductFormData = {
    sceneId: null,
    spuId: null,
    price: '0.00',
    isRecommend: false,
    recommendSort: 0,
    stock: 0,
}
