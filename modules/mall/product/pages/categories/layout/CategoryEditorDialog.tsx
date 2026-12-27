/**
 * 分类编辑弹窗：编辑名称、父分类、图片、排序与状态。
 * 复用约定：表单状态与回调由 CategoriesPage 注入，父分类候选取自扁平分类选项。
 * 关键约束：不直接发请求；提交期间禁用按钮；父分类排除自身，循环引用由后端二次校验。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { ProductCategoryItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { FlatCategoryOption } from '../../../utils'
import type { CategoryFormData } from '../Categories.types'
import type { FormEvent, ReactElement } from 'react'

export interface CategoryEditorDialogProps {
    open: boolean
    editing: ProductCategoryItem | null
    formData: CategoryFormData
    flatOptions: FlatCategoryOption[]
    isSubmitting: boolean
    onFormChange: (patch: Partial<CategoryFormData>) => void
    onPickImage: () => void
    onSubmit: () => void
    onClose: () => void
}

export const CategoryEditorDialog = ({
    open,
    editing,
    formData,
    flatOptions,
    isSubmitting,
    onFormChange,
    onPickImage,
    onSubmit,
    onClose,
}: CategoryEditorDialogProps): ReactElement => {
    const parentOptions = flatOptions.filter((option) => option.id !== editing?.id)

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSubmit()
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{editing === null ? '新建分类' : '编辑分类'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="category-name">
                            分类名称 *
                        </label>
                        <Input
                            id="category-name"
                            value={formData.name}
                            maxLength={128}
                            onChange={(event) => onFormChange({ name: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">父分类</span>
                        <Select
                            value={formData.parentId === null ? 'none' : String(formData.parentId)}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ parentId: next === 'none' ? null : Number(next) })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="none">无（顶级分类）</SelectItem>
                                {parentOptions.map((option) => (
                                    <SelectItem key={option.id} value={String(option.id)}>
                                        {'　'.repeat(option.depth)}
                                        {option.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="category-image">
                            分类图片
                        </label>
                        <div className="flex items-center gap-2">
                            <Input
                                id="category-image"
                                placeholder="http:// 或 https:// 图片地址"
                                value={formData.image}
                                onChange={(event) => onFormChange({ image: event.target.value })}
                            />
                            <Button type="button" variant="outline" onClick={onPickImage}>
                                选择图片
                            </Button>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="category-sort">
                                排序
                            </label>
                            <Input
                                id="category-sort"
                                type="number"
                                min={0}
                                value={String(formData.sort)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({ sort: Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0 })
                                }}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">状态</span>
                            <label className="flex h-8 items-center gap-2 text-sm">
                                <Checkbox
                                    checked={formData.status === 1}
                                    onCheckedChange={(checked) => onFormChange({ status: checked === true ? 1 : 0 })}
                                />
                                <span>启用</span>
                            </label>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            保存
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
