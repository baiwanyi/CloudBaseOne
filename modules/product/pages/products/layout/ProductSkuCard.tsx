/**
 * 商品规格与 SKU 卡片：维护多规格规格组、SKU 组合表，或单规格价格与库存。
 * 复用约定：表单与回调由商品编辑容器注入，SKU 组合由容器预先计算并传入。
 * 关键约束：不直接发请求；规格组变更经回调通知容器重新生成组合；编码输入仅作展示编辑。
 */
'use client'

import { useState } from 'react'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Checkbox } from '@components/ui/checkbox'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { ProductSkuTemplateItem } from '../../../product.contracts'
import type { SkuDraft } from '../../../utils'
import type { ProductFormData, ProductSpecDraft } from '../Products.types'
import type { ReactElement } from 'react'
import { formatSkuSpecValue } from '../Products.utils'

export interface ProductSkuCardProps {
    form: ProductFormData
    generatedSkus: SkuDraft[]
    onFormChange: (patch: Partial<ProductFormData>) => void
    onAddSpecGroup: () => void
    onSpecGroupChange: (index: number, patch: Partial<ProductSpecDraft>) => void
    onRemoveSpecGroup: (index: number) => void
    onSkuChange: (index: number, patch: Partial<SkuDraft>) => void
    skuTemplates: ProductSkuTemplateItem[]
    onApplyTemplate: (specs: ProductSpecDraft[]) => void
    onSaveTemplate: (name: string) => void
}

const parseNonNegative = (raw: string, integer = false): number => {
    const value = Number(raw)
    if (!Number.isFinite(value) || value < 0) return 0
    return integer ? Math.floor(value) : value
}

export const ProductSkuCard = ({
    form,
    generatedSkus,
    onFormChange,
    onAddSpecGroup,
    onSpecGroupChange,
    onRemoveSpecGroup,
    onSkuChange,
    skuTemplates,
    onApplyTemplate,
    onSaveTemplate,
}: ProductSkuCardProps): ReactElement => {
    const [isSaveTemplateOpen, setIsSaveTemplateOpen] = useState(false)
    const [templateName, setTemplateName] = useState('')

    const handleSaveTemplate = (): void => {
        if (templateName.trim().length === 0) return
        onSaveTemplate(templateName.trim())
        setTemplateName('')
        setIsSaveTemplateOpen(false)
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>价格与规格 SKU</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <label className="flex h-8 items-center gap-2 text-sm">
                    <Checkbox
                        checked={form.hasSku}
                        onCheckedChange={(checked) => onFormChange({ hasSku: checked === true })}
                    />
                    <span>多规格商品（启用规格组与 SKU 列表）</span>
                </label>
                {!form.hasSku ? (
                    <div className="grid gap-4 md:grid-cols-2">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="product-price">
                                售价 *
                            </label>
                            <Input
                                id="product-price"
                                type="number"
                                min={0}
                                step="0.01"
                                value={String(form.price)}
                                onChange={(event) => onFormChange({ price: parseNonNegative(event.target.value) })}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="product-stock">
                                库存
                            </label>
                            <Input
                                id="product-stock"
                                type="number"
                                min={0}
                                value={String(form.stock)}
                                onChange={(event) =>
                                    onFormChange({ stock: parseNonNegative(event.target.value, true) })
                                }
                            />
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col gap-4">
                        <div className="flex flex-wrap items-end gap-2 rounded-lg border p-3">
                            <div className="flex w-56 flex-col gap-1">
                                <span className="text-xs text-muted-foreground">套用 SKU 规格模板</span>
                                <Select
                                    value={undefined}
                                    onValueChange={(next) => {
                                        if (next === null || next === 'none') return
                                        const template = skuTemplates.find((item) => String(item.id) === next)
                                        if (template !== undefined) {
                                            onApplyTemplate(
                                                template.specs.map((group) => ({
                                                    name: group.name,
                                                    valuesText: group.values.join(','),
                                                })),
                                            )
                                        }
                                    }}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="选择模板" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="none">不选择</SelectItem>
                                        {skuTemplates.map((template) => (
                                            <SelectItem key={template.id} value={String(template.id)}>
                                                {template.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            {isSaveTemplateOpen ? (
                                <div className="flex items-end gap-2">
                                    <Input
                                        className="w-48"
                                        placeholder="模板名称"
                                        value={templateName}
                                        onChange={(event) => setTemplateName(event.target.value)}
                                    />
                                    <Button
                                        type="button"
                                        size="sm"
                                        disabled={templateName.trim().length === 0}
                                        onClick={handleSaveTemplate}
                                    >
                                        保存模板
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setIsSaveTemplateOpen(false)}
                                    >
                                        取消
                                    </Button>
                                </div>
                            ) : (
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => setIsSaveTemplateOpen(true)}
                                >
                                    将当前规格存为模板
                                </Button>
                            )}
                        </div>
                        <div className="flex flex-col gap-2">
                            {form.specGroups.length === 0 && (
                                <p className="text-sm text-muted-foreground">暂无规格组，请点击「添加规格组」。</p>
                            )}
                            {form.specGroups.map((group, index) => (
                                <div key={`spec-${String(index)}`} className="flex items-end gap-2">
                                    <div className="flex w-48 flex-col gap-1">
                                        <span className="text-xs text-muted-foreground">规格名称</span>
                                        <Input
                                            placeholder="如：颜色"
                                            value={group.name}
                                            onChange={(event) => onSpecGroupChange(index, { name: event.target.value })}
                                        />
                                    </div>
                                    <div className="flex flex-1 flex-col gap-1">
                                        <span className="text-xs text-muted-foreground">规格值（逗号分隔）</span>
                                        <Input
                                            placeholder="如：红色,蓝色"
                                            value={group.valuesText}
                                            onChange={(event) =>
                                                onSpecGroupChange(index, { valuesText: event.target.value })
                                            }
                                        />
                                    </div>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => onRemoveSpecGroup(index)}
                                    >
                                        删除组
                                    </Button>
                                </div>
                            ))}
                            <div>
                                <Button type="button" variant="outline" size="sm" onClick={onAddSpecGroup}>
                                    添加规格组
                                </Button>
                            </div>
                        </div>
                        {generatedSkus.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                填写有效的规格名称与规格值后，将自动生成 SKU 组合列表。
                            </p>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>规格</TableHead>
                                        <TableHead className="w-32">售价</TableHead>
                                        <TableHead className="w-28">库存</TableHead>
                                        <TableHead className="w-48">SKU 编码</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {generatedSkus.map((sku, index) => (
                                        <TableRow key={sku.specValue}>
                                            <TableCell>
                                                <div className="flex flex-col">
                                                    <span className="text-sm">
                                                        {formatSkuSpecValue(sku.specValue) === sku.specValue
                                                            ? sku.specName
                                                            : formatSkuSpecValue(sku.specValue)}
                                                    </span>
                                                    <span className="text-xs text-muted-foreground">
                                                        {sku.specName}
                                                    </span>
                                                </div>
                                            </TableCell>
                                            <TableCell>
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    step="0.01"
                                                    value={String(sku.price)}
                                                    onChange={(event) =>
                                                        onSkuChange(index, {
                                                            price: parseNonNegative(event.target.value),
                                                        })
                                                    }
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    value={String(sku.stock)}
                                                    onChange={(event) =>
                                                        onSkuChange(index, {
                                                            stock: parseNonNegative(event.target.value, true),
                                                        })
                                                    }
                                                />
                                            </TableCell>
                                            <TableCell>
                                                <Input
                                                    placeholder="唯一编码"
                                                    value={sku.code}
                                                    onChange={(event) =>
                                                        onSkuChange(index, { code: event.target.value })
                                                    }
                                                />
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </div>
                )}
            </CardContent>
        </Card>
    )
}
