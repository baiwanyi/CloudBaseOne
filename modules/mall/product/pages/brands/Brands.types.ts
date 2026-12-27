/**
 * 品牌表单类型：定义品牌编辑弹窗的表单结构与初始值。
 * 复用约定：字段与 ProductBrandUpsertInput 对齐，空值与提交转换在写操作 Hook 中完成。
 * 关键约束：表单内不保存业务 ID，编辑目标由弹窗状态单独持有。
 */

/** 品牌表单数据 */
export interface BrandFormData {
    name: string
    image: string
    description: string
    sort: number
    status: 0 | 1
}

/** 品牌表单初始值与新建默认值 */
export const INITIAL_BRAND_FORM: BrandFormData = {
    name: '',
    image: '',
    description: '',
    sort: 0,
    status: 1,
}
