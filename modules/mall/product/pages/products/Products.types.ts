/**
 * 商品页面类型：定义商品编辑表单数据与属性输入草稿。
 * 复用约定：规格组与 SKU 草稿复用模块工具类型，表单字段在提交时映射为契约入参。
 * 关键约束：表单内保留单规格 SKU 的 ID 以维持库存流水关联，不参与表单展示。
 */
import type { MallChannel } from '../../../../../cloudfunctions/product/product.types'
import type { SkuDraft } from '../../utils'

/** 商品属性输入草稿 */
export interface ProductAttributeForm {
    attributeId: number
    value: string
}

/** 规格组输入草稿：规格值以逗号分隔文本编辑 */
export interface ProductSpecDraft {
    name: string
    valuesText: string
}

/** 商品编辑表单数据 */
export interface ProductFormData {
    title: string
    categoryId: number | null
    brandId: number | null
    code: string
    summary: string
    details: string
    suggestPrice: string
    hasSku: boolean
    price: string
    stock: number
    cover: string
    images: string[]
    sort: number
    status: 0 | 1
    mallVisible: boolean
    mallChannel: MallChannel
    aftersaleTemplateId: number | null
    singleSkuId: number | null
    specGroups: ProductSpecDraft[]
    skuEntries: SkuDraft[]
    attributes: ProductAttributeForm[]
}
