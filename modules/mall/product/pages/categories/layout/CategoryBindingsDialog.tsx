/**
 * 分类属性绑定弹窗：展示指定分类及其祖先绑定的属性，并支持绑定与移除。
 * 复用约定：绑定列表、属性定义与表单状态由 CategoriesPage 注入，写入经回调触发。
 * 关键约束：不直接发请求；无属性定义时禁用添加；绑定进行中禁用操作按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import type {
    ProductAttributeItem,
    ProductCategoryAttributeItem,
    ProductCategoryItem,
} from '../../../../../../cloudfunctions/product/product.contracts'
import type { BindingFormData } from '../Categories.types'
import type { ReactElement } from 'react'
import { INPUT_TYPE_LABELS } from '../../../utils'

export interface CategoryBindingsDialogProps {
    open: boolean
    category: ProductCategoryItem | null
    bindings: ProductCategoryAttributeItem[]
    attributes: ProductAttributeItem[]
    bindingForm: BindingFormData
    isLoading: boolean
    isPending: boolean
    onFormChange: (patch: Partial<BindingFormData>) => void
    onAdd: () => void
    onRemove: (binding: ProductCategoryAttributeItem) => void
    onClose: () => void
}

export const CategoryBindingsDialog = ({
    open,
    category,
    bindings,
    attributes,
    bindingForm,
    isLoading,
    isPending,
    onFormChange,
    onAdd,
    onRemove,
    onClose,
}: CategoryBindingsDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-2xl">
            <DialogHeader>
                <DialogTitle>属性绑定{category === null ? '' : ` - ${category.name}`}</DialogTitle>
                <DialogDescription>展示该分类及其祖先分类绑定的属性，商品所属分类可填写这些属性。</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-2 rounded-lg border p-3">
                    <span className="text-sm font-medium">添加绑定</span>
                    {attributes.length === 0 ? (
                        <p className="text-sm text-muted-foreground">暂无属性定义，请先在属性管理中创建属性。</p>
                    ) : (
                        <div className="flex flex-wrap items-end gap-3">
                            <div className="flex min-w-48 flex-1 flex-col gap-1">
                                <span className="text-xs text-muted-foreground">属性定义</span>
                                <Select
                                    value={
                                        bindingForm.attributeId === null ? undefined : String(bindingForm.attributeId)
                                    }
                                    onValueChange={(next) => {
                                        if (next === null) return
                                        onFormChange({ attributeId: Number(next) })
                                    }}
                                >
                                    <SelectTrigger className="w-full">
                                        <SelectValue placeholder="请选择属性" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {attributes.map((attribute) => (
                                            <SelectItem key={attribute.id} value={String(attribute.id)}>
                                                {attribute.name}（{INPUT_TYPE_LABELS[attribute.inputType]}）
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="flex flex-col gap-1">
                                <span className="text-xs text-muted-foreground">排序</span>
                                <Input
                                    className="w-24"
                                    type="number"
                                    min={0}
                                    value={String(bindingForm.sort)}
                                    onChange={(event) => {
                                        const value = Number(event.target.value)
                                        onFormChange({
                                            sort: Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0,
                                        })
                                    }}
                                />
                            </div>
                            <label className="flex h-8 items-center gap-2 text-sm">
                                <Checkbox
                                    checked={bindingForm.isRequired}
                                    onCheckedChange={(checked) => onFormChange({ isRequired: checked === true })}
                                />
                                <span>必填</span>
                            </label>
                            <Button disabled={isPending || bindingForm.attributeId === null} onClick={onAdd}>
                                添加绑定
                            </Button>
                        </div>
                    )}
                </div>
                {isLoading ? (
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-8 w-full" />
                    </div>
                ) : bindings.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">暂无属性绑定</p>
                ) : (
                    <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                        {bindings.map((binding) => (
                            <div
                                key={binding.id}
                                className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
                            >
                                <div className="flex flex-col">
                                    <span className="text-sm">{binding.attributeName}</span>
                                    <span className="text-xs text-muted-foreground">
                                        {INPUT_TYPE_LABELS[binding.inputType]}
                                        {binding.isRequired ? ' · 必填' : ' · 可选'}
                                        {' · 排序 '}
                                        {binding.sort}
                                    </span>
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isPending}
                                    onClick={() => onRemove(binding)}
                                >
                                    移除
                                </Button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
            <DialogFooter>
                <Button variant="outline" onClick={onClose}>
                    关闭
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
)
