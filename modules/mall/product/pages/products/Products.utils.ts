/**
 * 商品页面工具：构建编辑表单初始值、规格组转换与 SKU 展示文本。
 * 复用约定：规格组合生成与 JSON 规范化复用模块 utils，表单类型取自 Products.types。
 * 关键约束：解析规格分组时忽略「默认」单规格 SKU；数值非法时回退 0。
 */
import { formatCentsToYuan } from '@packages/fn/amount'
import type { ProductDetail } from '../../../../../cloudfunctions/product/product.contracts'
import type { SkuDraft, SpecGroupDraft } from '../../utils'
import type { ProductFormData, ProductSpecDraft } from './Products.types'
import { normalizeSpecValue } from '../../utils'

/** 将表单规格组草稿转换为生成组合用的规格组 */
export function toSpecGroupDrafts(groups: readonly ProductSpecDraft[]): SpecGroupDraft[] {
    return groups.map((group) => ({
        name: group.name.trim(),
        values: group.valuesText
            .split(/[,，]/u)
            .map((item) => item.trim())
            .filter((item) => item.length > 0),
    }))
}

/** SKU 规格展示文本：从 specValue JSON 中按值拼接 */
export function formatSkuSpecValue(specValue: string): string {
    try {
        const parsed: unknown = JSON.parse(specValue)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            const values = Object.values(parsed).filter((item): item is string => typeof item === 'string')
            return values.length > 0 ? values.join(' / ') : specValue
        }
    } catch {
        // 非法 JSON 原样展示
    }
    return specValue
}

/** 解析 SKU 规格名与规格值，构建规格组草稿（保持出现顺序） */
function parseSpecGroups(skus: readonly SkuDraft[]): ProductSpecDraft[] {
    const groupMap = new Map<string, Set<string>>()
    skus.forEach((sku) => {
        if (sku.specName === '默认') return
        const names = sku.specName
            .split(';')
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
        let values: Record<string, unknown> = {}
        try {
            const parsed: unknown = JSON.parse(sku.specValue)
            if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
                values = Object.fromEntries(Object.entries(parsed))
            }
        } catch {
            values = {}
        }
        names.forEach((name) => {
            const value = values[name]
            const set = groupMap.get(name) ?? new Set<string>()
            if (typeof value === 'string' && value.length > 0) set.add(value)
            groupMap.set(name, set)
        })
    })
    return Array.from(groupMap.entries()).map(([name, values]) => ({
        name,
        valuesText: Array.from(values).join(','),
    }))
}

/** 构建商品编辑表单初始值：详情为空时返回新建默认值 */
export function createInitialProductForm(detail: ProductDetail | null): ProductFormData {
    if (detail === null) {
        return {
            title: '',
            categoryId: null,
            brandId: null,
            code: '',
            summary: '',
            details: '',
            suggestPrice: '0.00',
            hasSku: false,
            price: '0.00',
            stock: 0,
            cover: '',
            images: [],
            sort: 0,
            status: 1,
            mallVisible: false,
            mallChannel: 'GENERAL',
            aftersaleTemplateId: null,
            singleSkuId: null,
            specGroups: [],
            skuEntries: [],
            attributes: [],
        }
    }
    const defaultSku = detail.hasSku ? null : (detail.skus[0] ?? null)
    const skuEntries: SkuDraft[] = detail.hasSku
        ? detail.skus
              .filter((sku) => sku.specName !== '默认')
              .map((sku) => ({
                  id: sku.id,
                  specName: sku.specName,
                  specValue: normalizeSpecValue(sku.specValue),
                  price: formatCentsToYuan(sku.priceCents),
                  stock: sku.stock,
                  code: sku.code ?? '',
                  image: sku.image ?? '',
              }))
        : []
    const defaultPrice = defaultSku === null ? '0.00' : formatCentsToYuan(defaultSku.priceCents)

    return {
        title: detail.title,
        categoryId: detail.categoryId,
        brandId: detail.brandId,
        code: detail.code ?? '',
        summary: detail.summary ?? '',
        details: detail.details ?? '',
        suggestPrice: formatCentsToYuan(detail.suggestPriceCents),
        hasSku: detail.hasSku,
        price: defaultPrice,
        stock: defaultSku?.stock ?? 0,
        cover: detail.cover ?? '',
        images: [...detail.images],
        sort: detail.sort,
        status: detail.status === 1 ? 1 : 0,
        mallVisible: detail.mallVisible,
        mallChannel: detail.mallChannel,
        aftersaleTemplateId: null,
        singleSkuId: defaultSku?.id ?? null,
        specGroups: parseSpecGroups(skuEntries),
        skuEntries,
        attributes: detail.attributes.map((item) => ({
            attributeId: item.attributeId,
            value: item.value,
        })),
    }
}
