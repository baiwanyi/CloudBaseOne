/**
 * 售后模板页面类型：定义模板编辑表单数据与默认值。
 * 复用约定：正文以 Markdown 原文存储，字段与 ProductAftersaleTemplateUpsertInput 对齐。
 * 关键约束：表单内不保存模板 ID，编辑目标由弹窗状态单独管理。
 */

/** 售后模板表单数据 */
export interface AftersaleTemplateFormData {
    title: string
    content: string
    sort: number
    status: 0 | 1
}

/** 售后模板表单默认值 */
export const INITIAL_AFTERSALE_FORM: AftersaleTemplateFormData = {
    title: '',
    content: '',
    sort: 0,
    status: 1,
}
