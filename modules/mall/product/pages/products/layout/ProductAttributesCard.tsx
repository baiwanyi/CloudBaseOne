/**
 * 分类属性填写卡片：按分类绑定的属性定义渲染输入项并维护属性值草稿。
 * 复用约定：绑定列表、属性定义与草稿由商品编辑容器注入，值变更经回调回传。
 * 关键约束：不直接发请求；属性值以字符串保存，预设值仅作输入提示。
 */
'use client'

import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import type { ProductAttributeItem, ProductCategoryAttributeItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ProductAttributeForm } from '../Products.types'
import type { ReactElement } from 'react'

export interface ProductAttributesCardProps {
    bindings: ProductCategoryAttributeItem[]
    attributes: ProductAttributeItem[]
    values: ProductAttributeForm[]
    onChange: (values: ProductAttributeForm[]) => void
}

export const ProductAttributesCard = ({
    bindings,
    attributes,
    values,
    onChange,
}: ProductAttributesCardProps): ReactElement => {
    const handleValueChange = (attributeId: number, value: string): void => {
        const isExisting = values.some((item) => item.attributeId === attributeId)
        if (!isExisting) {
            onChange([...values, { attributeId, value }])
            return
        }
        onChange(values.map((item) => (item.attributeId === attributeId ? { ...item, value } : item)))
    }

    return (
        <Card>
            <CardHeader>
                <CardTitle>分类属性</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 md:grid-cols-2">
                {bindings.map((binding) => {
                    const definition = attributes.find((item) => item.id === binding.attributeId)
                    const currentValue = values.find((item) => item.attributeId === binding.attributeId)?.value ?? ''
                    const presetHint =
                        definition !== undefined && definition.presetValues.length > 0
                            ? `可选值：${definition.presetValues.map((value) => value.value).join(' / ')}`
                            : '请输入属性值'
                    return (
                        <div key={binding.id} className="flex flex-col gap-1">
                            <label
                                className="text-sm text-muted-foreground"
                                htmlFor={`spu-attr-${String(binding.attributeId)}`}
                            >
                                {binding.attributeName}
                                {binding.isRequired ? ' *' : ''}
                            </label>
                            <Input
                                id={`spu-attr-${String(binding.attributeId)}`}
                                placeholder={presetHint}
                                value={currentValue}
                                onChange={(event) => handleValueChange(binding.attributeId, event.target.value)}
                            />
                        </div>
                    )
                })}
            </CardContent>
        </Card>
    )
}
