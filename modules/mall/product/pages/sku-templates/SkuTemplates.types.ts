/**
 * SKU 模板页面类型：定义规格组输入草稿与模板表单数据。
 * 复用约定：提交时按模块工具解析逗号分隔规格值，转换为 ProductSpecGroupItem[]。
 * 关键约束：表单内不持有模板 ID，编辑目标由弹窗状态单独管理。
 */

/** 规格组表单草稿 */
export interface TemplateSpecDraft {
    name: string
    valuesText: string
}

/** SKU 模板表单数据 */
export interface SkuTemplateFormData {
    name: string
    sort: number
    specs: TemplateSpecDraft[]
}

/** SKU 模板表单默认值 */
export const INITIAL_SKU_TEMPLATE_FORM: SkuTemplateFormData = {
    name: '',
    sort: 0,
    specs: [{ name: '', valuesText: '' }],
}
