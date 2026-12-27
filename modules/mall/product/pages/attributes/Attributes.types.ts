/**
 * 属性页面类型：定义属性分组、属性定义与预设值的表单结构及默认值。
 * 复用约定：表单字段与契约 DTO 对齐，提交时的空值转换在写操作 Hook 中完成。
 * 关键约束：编辑目标由弹窗状态持有，表单内仅保存可编辑字段。
 */
import type { ProductInputType } from '../../../../../cloudfunctions/product/product.contracts'

/** 属性分组表单 */
export interface GroupFormData {
    name: string
    sort: number
    status: 0 | 1
    remark: string
}

/** 属性分组表单默认值 */
export const INITIAL_GROUP_FORM: GroupFormData = {
    name: '',
    sort: 0,
    status: 1,
    remark: '',
}

/** 属性定义表单 */
export interface AttributeFormData {
    groupId: number
    name: string
    inputType: ProductInputType
    isRequired: boolean
    sort: number
    status: 0 | 1
    remark: string
}

/** 属性定义表单默认值（groupId 由打开弹窗时按分组回填） */
export const INITIAL_ATTRIBUTE_FORM: AttributeFormData = {
    groupId: 0,
    name: '',
    inputType: 'input',
    isRequired: false,
    sort: 0,
    status: 1,
    remark: '',
}

/** 属性预设值表单 */
export interface ValueFormData {
    value: string
    sort: number
}

/** 属性预设值表单默认值 */
export const INITIAL_VALUE_FORM: ValueFormData = {
    value: '',
    sort: 0,
}
