/**
 * 商品编辑容器：初始化表单、维护规格组/SKU/属性草稿并校验后组装保存入参。
 * 复用约定：基础信息、规格 SKU 与分类属性拆为私有布局卡片；图片选择与分类变更经页面回调注入。
 * 关键约束：仅在挂载时由详情生成初始表单（页面以 key 重置）；提交前校验标题、规格与编码唯一性。
 */
'use client'

import { useMemo, useState } from 'react'
import { Button } from '@components/ui/button'
import { parseYuanToCents } from '@packages/fn/amount'
import { ProductAttributesCard } from './ProductAttributesCard'
import { ProductBasicCard } from './ProductBasicCard'
import { ProductSkuCard } from './ProductSkuCard'
import type {
    ProductAftersaleTemplateItem,
    ProductAttributeItem,
    ProductCategoryAttributeItem,
    ProductDetail,
    ProductSkuTemplateItem,
    ProductSkuInput,
    ProductSpecGroupItem,
    ProductUpsertInput,
} from '../../../../../../cloudfunctions/product/product.contracts'
import type { ProductBrandOption } from '../../../services/product.service'
import type { FlatCategoryOption, SkuDraft } from '../../../utils'
import type { ProductFormData, ProductSpecDraft } from '../Products.types'
import type { FormEvent, ReactElement } from 'react'
import { generateSkuDrafts } from '../../../utils'
import { createInitialProductForm, toSpecGroupDrafts } from '../Products.utils'

export interface ProductEditorProps {
    detail: ProductDetail | null
    categoryOptions: FlatCategoryOption[]
    brands: ProductBrandOption[]
    categoryAttributes: ProductCategoryAttributeItem[]
    attributes: ProductAttributeItem[]
    isSubmitting: boolean
    onPickImage: () => Promise<string | null>
    onSubmit: (input: ProductUpsertInput) => void
    onValidationError: (message: string) => void
    onCategoryChange: (categoryId: number | null) => void
    onCancel: () => void
    initialAftersaleTemplateId: number | null
    skuTemplates: ProductSkuTemplateItem[]
    aftersaleTemplates: ProductAftersaleTemplateItem[]
    onSaveSkuTemplate: (name: string, specs: ProductSpecGroupItem[]) => void
}

const SKU_CODE_PATTERN = /^[A-Za-z0-9_-]+$/u

const parsePriceCentsOrNull = (value: string): number | null => {
    try {
        return parseYuanToCents(value)
    } catch {
        return null
    }
}

export const ProductEditor = ({
    detail,
    categoryOptions,
    brands,
    categoryAttributes,
    attributes,
    isSubmitting,
    onPickImage,
    onSubmit,
    onValidationError,
    onCategoryChange,
    onCancel,
    initialAftersaleTemplateId,
    skuTemplates,
    aftersaleTemplates,
    onSaveSkuTemplate,
}: ProductEditorProps): ReactElement => {
    const [form, setForm] = useState<ProductFormData>(() => ({
        ...createInitialProductForm(detail),
        aftersaleTemplateId: initialAftersaleTemplateId,
    }))

    const specDrafts = useMemo(() => toSpecGroupDrafts(form.specGroups), [form.specGroups])
    const generatedSkus = useMemo(() => generateSkuDrafts(specDrafts, form.skuEntries), [specDrafts, form.skuEntries])

    const handleFormChange = (patch: Partial<ProductFormData>): void => {
        setForm((previous) => ({ ...previous, ...patch }))
    }

    const handleCategoryChange = (categoryId: number | null): void => {
        setForm((previous) => ({ ...previous, categoryId, attributes: [] }))
        onCategoryChange(categoryId)
    }

    const handleAddSpecGroup = (): void => {
        setForm((previous) => ({
            ...previous,
            specGroups: [...previous.specGroups, { name: '', valuesText: '' }],
        }))
    }

    const handleSpecGroupChange = (index: number, patch: Partial<ProductSpecDraft>): void => {
        setForm((previous) => ({
            ...previous,
            specGroups: previous.specGroups.map((group, groupIndex) =>
                groupIndex === index ? { ...group, ...patch } : group,
            ),
        }))
    }

    const handleRemoveSpecGroup = (index: number): void => {
        setForm((previous) => ({
            ...previous,
            specGroups: previous.specGroups.filter((_, groupIndex) => groupIndex !== index),
        }))
    }

    const handleSkuChange = (index: number, patch: Partial<SkuDraft>): void => {
        const next = [...generatedSkus]
        const current = next[index]
        if (current === undefined) return
        next[index] = { ...current, ...patch }
        setForm((previous) => ({ ...previous, skuEntries: next }))
    }

    const validateAndBuild = (): ProductUpsertInput | null => {
        if (form.title.trim().length === 0) {
            onValidationError('商品标题不能为空')
            return null
        }
        if (form.hasSku) {
            if (form.specGroups.length === 0) {
                onValidationError('多规格商品至少需要一组规格')
                return null
            }
            if (
                form.specGroups.some((group) => group.name.trim().length === 0 || group.valuesText.trim().length === 0)
            ) {
                onValidationError('请完整填写规格名称与规格值')
                return null
            }
            const names = form.specGroups.map((group) => group.name.trim())
            if (new Set(names).size !== names.length) {
                onValidationError('规格名称不能重复')
                return null
            }
            if (generatedSkus.length === 0) {
                onValidationError('多规格商品至少需要一个有效规格组合')
                return null
            }
            const codes = generatedSkus.map((sku) => sku.code.trim()).filter((code) => code.length > 0)
            if (new Set(codes).size !== codes.length) {
                onValidationError('SKU 商品编码（code）不能重复')
                return null
            }
            const invalidCode = codes.find((code) => !SKU_CODE_PATTERN.test(code))
            if (invalidCode !== undefined) {
                onValidationError(`SKU 编码「${invalidCode}」仅支持字母、数字、下划线和连字符`)
                return null
            }
        }
        const suggestPriceCents = parsePriceCentsOrNull(form.suggestPrice)
        if (suggestPriceCents === null) {
            onValidationError('建议售价格式不正确（请输入最多两位小数的非负元金额）')
            return null
        }
        const skus: ProductSkuInput[] = []
        if (form.hasSku) {
            for (const sku of generatedSkus) {
                const priceCents = parsePriceCentsOrNull(sku.price)
                if (priceCents === null) {
                    onValidationError('SKU 价格格式不正确（请输入最多两位小数的非负元金额）')
                    return null
                }
                skus.push({
                    ...(sku.id === undefined ? {} : { id: sku.id }),
                    specName: sku.specName,
                    specValue: sku.specValue,
                    priceCents,
                    stock: sku.stock,
                    code: sku.code.trim() || null,
                    image: sku.image.trim() || null,
                })
            }
        } else {
            const priceCents = parsePriceCentsOrNull(form.price)
            if (priceCents === null) {
                onValidationError('售价格式不正确（请输入最多两位小数的非负元金额）')
                return null
            }
            skus.push({
                ...(form.singleSkuId === null ? {} : { id: form.singleSkuId }),
                specName: '默认',
                specValue: '{}',
                priceCents,
                stock: form.stock,
                code: null,
                image: null,
            })
        }
        return {
            ...(detail === null ? {} : { id: detail.id }),
            title: form.title.trim(),
            categoryId: form.categoryId,
            brandId: form.brandId,
            code: form.code.trim() || null,
            summary: form.summary.trim() || null,
            details: form.details.trim() || null,
            suggestPriceCents,
            hasSku: form.hasSku,
            cover: form.cover.trim() || null,
            images: form.images,
            sort: form.sort,
            status: form.status,
            mallVisible: form.mallVisible,
            mallChannel: form.mallChannel,
            aftersaleTemplateId: form.aftersaleTemplateId,
            skus,
            attributes: form.attributes
                .filter((item) => item.value.trim().length > 0)
                .map((item) => ({ attributeId: item.attributeId, value: item.value.trim() })),
        }
    }

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const input = validateAndBuild()
        if (input !== null) onSubmit(input)
    }

    return (
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
            <ProductBasicCard
                form={form}
                categoryOptions={categoryOptions}
                brands={brands}
                onFormChange={handleFormChange}
                onCategoryChange={handleCategoryChange}
                onPickImage={onPickImage}
                aftersaleTemplates={aftersaleTemplates}
                aftersaleTemplateId={form.aftersaleTemplateId}
                onAftersaleTemplateChange={(id) => handleFormChange({ aftersaleTemplateId: id })}
            />
            <ProductSkuCard
                form={form}
                generatedSkus={generatedSkus}
                onFormChange={handleFormChange}
                onAddSpecGroup={handleAddSpecGroup}
                onSpecGroupChange={handleSpecGroupChange}
                onRemoveSpecGroup={handleRemoveSpecGroup}
                onSkuChange={handleSkuChange}
                skuTemplates={skuTemplates}
                onApplyTemplate={(specs) => handleFormChange({ specGroups: specs })}
                onSaveTemplate={(name) => onSaveSkuTemplate(name, specDrafts)}
            />
            {categoryAttributes.length > 0 && (
                <ProductAttributesCard
                    bindings={categoryAttributes}
                    attributes={attributes}
                    values={form.attributes}
                    onChange={(values) => handleFormChange({ attributes: values })}
                />
            )}
            <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={onCancel}>
                    取消
                </Button>
                <Button type="submit" disabled={isSubmitting}>
                    {isSubmitting ? '保存中...' : '保存商品'}
                </Button>
            </div>
        </form>
    )
}
