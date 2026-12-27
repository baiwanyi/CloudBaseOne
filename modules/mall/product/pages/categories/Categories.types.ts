/**
 * 分类页面类型：定义分类编辑表单与分类属性绑定表单结构。
 * 复用约定：字段与合同契约对齐，提交时的空值转换在写操作 Hook 中完成。
 * 关键约束：表单内不持有业务 ID，编辑目标由弹窗状态单独管理。
 */

/** 分类表单数据 */
export interface CategoryFormData {
    name: string
    parentId: number | null
    image: string
    sort: number
    status: 0 | 1
}

/** 分类表单默认值 */
export const INITIAL_CATEGORY_FORM: CategoryFormData = {
    name: '',
    parentId: null,
    image: '',
    sort: 0,
    status: 1,
}

/** 分类属性绑定表单数据 */
export interface BindingFormData {
    attributeId: number | null
    isRequired: boolean
    sort: number
}

/** 分类属性绑定表单默认值 */
export const INITIAL_BINDING_FORM: BindingFormData = {
    attributeId: null,
    isRequired: false,
    sort: 0,
}
