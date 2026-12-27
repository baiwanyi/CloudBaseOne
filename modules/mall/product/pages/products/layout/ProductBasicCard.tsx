/**
 * 商品基础信息卡片：编辑分类、品牌、标题、编码、简介、售价、封面/图片、排序、状态与详情。
 * 复用约定：表单数据与回调由产品编辑容器注入，图片经媒体选择器回调回传 URL。
 * 关键约束：不直接发请求；分类变更经独立回调通知以重置属性值；图片地址仅接受合法 URL。
 */
'use client'

import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Checkbox } from '@components/ui/checkbox'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Textarea } from '@components/ui/textarea'
import { MarkdownEditorField } from '@packages/blocks/MarkdownEditor'
import type { ProductAftersaleTemplateItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ProductBrandOption } from '../../../services/product.service'
import type { FlatCategoryOption } from '../../../utils'
import type { ProductFormData } from '../Products.types'
import type { ReactElement } from 'react'
import {
    isMallChannel,
    MALL_CHANNEL_LABELS,
    MALL_CHANNELS,
} from '../../../../../../cloudfunctions/product/product.types'

export interface ProductBasicCardProps {
    form: ProductFormData
    categoryOptions: FlatCategoryOption[]
    brands: ProductBrandOption[]
    onFormChange: (patch: Partial<ProductFormData>) => void
    onCategoryChange: (categoryId: number | null) => void
    onPickImage: () => Promise<string | null>
    aftersaleTemplates: ProductAftersaleTemplateItem[]
    aftersaleTemplateId: number | null
    onAftersaleTemplateChange: (id: number | null) => void
}

const parseNonNegative = (raw: string, integer = false): number => {
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) return 0
    return integer ? Math.floor(value) : value
}

export const ProductBasicCard = ({
    form,
    categoryOptions,
    brands,
    onFormChange,
    onCategoryChange,
    onPickImage,
    aftersaleTemplates,
    aftersaleTemplateId,
    onAftersaleTemplateChange,
}: ProductBasicCardProps): ReactElement => {
    const handlePickCover = async (): Promise<void> => {
        const url = await onPickImage()
        if (url !== null) onFormChange({ cover: url })
    }
    const handleAddImage = async (): Promise<void> => {
        const url = await onPickImage()
        if (url !== null) onFormChange({ images: [...form.images, url] })
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>基本信息</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <div className="grid gap-4 md:grid-cols-2">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="product-title">
                            商品标题 *
                        </label>
                        <Input
                            id="product-title"
                            maxLength={256}
                            placeholder="请输入商品标题"
                            value={form.title}
                            onChange={(event) => onFormChange({ title: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="product-code">
                            商品编码
                        </label>
                        <Input
                            id="product-code"
                            maxLength={64}
                            placeholder="留空表示不设置"
                            value={form.code}
                            onChange={(event) => onFormChange({ code: event.target.value })}
                        />
                    </div>
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">商品分类</span>
                        <Select
                            value={form.categoryId === null ? 'none' : String(form.categoryId)}
                            onValueChange={(next) => {
                                if (next === null) return
                                onCategoryChange(next === 'none' ? null : Number(next))
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">未选择分类</SelectItem>
                                {categoryOptions.map((option) => (
                                    <SelectItem key={option.id} value={String(option.id)}>
                                        {'　'.repeat(option.depth)}
                                        {option.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">商品品牌</span>
                        <Select
                            value={form.brandId === null ? 'none' : String(form.brandId)}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ brandId: next === 'none' ? null : Number(next) })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">未选择品牌</SelectItem>
                                {brands.map((brand) => (
                                    <SelectItem key={brand.id} value={String(brand.id)}>
                                        {brand.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="product-suggest-price">
                            建议售价（划线价）
                        </label>
                        <Input
                            id="product-suggest-price"
                            type="number"
                            min={0}
                            step="0.01"
                            value={form.suggestPrice}
                            onChange={(event) => onFormChange({ suggestPrice: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">商城可见</span>
                        <label className="flex h-9 items-center gap-2 text-sm">
                            <Checkbox
                                checked={form.mallVisible}
                                onCheckedChange={(checked) => onFormChange({ mallVisible: checked === true })}
                            />
                            <span>允许在商城渠道展示</span>
                        </label>
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">商城频道</span>
                        <Select
                            value={form.mallChannel}
                            onValueChange={(next) => {
                                if (next !== null && isMallChannel(next)) onFormChange({ mallChannel: next })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {MALL_CHANNELS.map((channel) => (
                                    <SelectItem key={channel} value={channel}>
                                        {MALL_CHANNEL_LABELS[channel]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <div className="flex flex-col gap-1">
                    <span className="text-sm text-muted-foreground">售后模板</span>
                    <Select
                        value={aftersaleTemplateId === null ? 'none' : String(aftersaleTemplateId)}
                        onValueChange={(next) => {
                            if (next === null) return
                            onAftersaleTemplateChange(next === 'none' ? null : Number(next))
                        }}
                    >
                        <SelectTrigger className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="none">未选择售后模板</SelectItem>
                            {aftersaleTemplates.map((template) => (
                                <SelectItem key={template.id} value={String(template.id)}>
                                    {template.title}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <div className="flex flex-col gap-1">
                    <label className="text-sm text-muted-foreground" htmlFor="product-summary">
                        商品简介
                    </label>
                    <Textarea
                        id="product-summary"
                        rows={2}
                        maxLength={256}
                        value={form.summary}
                        onChange={(event) => onFormChange({ summary: event.target.value })}
                    />
                </div>
                <div className="flex flex-col gap-1">
                    <label className="text-sm text-muted-foreground" htmlFor="product-details">
                        商品详情
                    </label>
                    <MarkdownEditorField
                        path="product/details.md"
                        value={form.details}
                        onChange={(details) => onFormChange({ details })}
                        onRequestImage={onPickImage}
                    />
                </div>
                <div className="grid gap-4 md:grid-cols-3">
                    <div className="flex flex-col gap-1 md:col-span-2">
                        <label className="text-sm text-muted-foreground" htmlFor="product-cover">
                            封面图地址
                        </label>
                        <div className="flex items-center gap-2">
                            <Input
                                id="product-cover"
                                placeholder="http:// 或 https:// 图片地址"
                                value={form.cover}
                                onChange={(event) => onFormChange({ cover: event.target.value })}
                            />
                            <Button type="button" variant="outline" onClick={() => void handlePickCover()}>
                                选择封面
                            </Button>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="product-sort">
                            排序
                        </label>
                        <Input
                            id="product-sort"
                            type="number"
                            min={0}
                            value={String(form.sort)}
                            onChange={(event) => onFormChange({ sort: parseNonNegative(event.target.value, true) })}
                        />
                    </div>
                </div>
                <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                        <span className="text-sm text-muted-foreground">商品图片（{form.images.length}）</span>
                        <Button type="button" variant="outline" size="sm" onClick={() => void handleAddImage()}>
                            添加图片
                        </Button>
                    </div>
                    {form.images.length === 0 ? (
                        <p className="text-sm text-muted-foreground">暂无图片，可点击「添加图片」从媒体库选择。</p>
                    ) : (
                        <div className="flex flex-col gap-2">
                            {form.images.map((url, index) => (
                                <div key={`${url}-${String(index)}`} className="flex items-center gap-2">
                                    <Input value={url} readOnly />
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() =>
                                            onFormChange({
                                                images: form.images.filter((_, itemIndex) => itemIndex !== index),
                                            })
                                        }
                                    >
                                        移除
                                    </Button>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
                <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox
                        checked={form.status === 1}
                        onCheckedChange={(checked) => onFormChange({ status: checked === true ? 1 : 0 })}
                    />
                    <span>上架销售</span>
                </label>
            </CardContent>
        </Card>
    )
}
