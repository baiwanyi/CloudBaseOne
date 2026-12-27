/**
 * 品牌编辑弹窗：编辑名称、图片、简介、排序与状态。
 * 复用约定：表单状态与提交回调由 BrandsPage 注入，图片经媒体选择器回传 URL。
 * 关键约束：不直接发请求；提交期间禁用按钮并保持弹窗打开，图片支持从媒体库选择。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { ProductBrandItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { BrandFormData } from '../Brands.types'
import type { FormEvent, ReactElement } from 'react'

export interface BrandsEditorDialogProps {
    open: boolean
    editing: ProductBrandItem | null
    formData: BrandFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<BrandFormData>) => void
    onPickImage: () => void
    onSubmit: () => void
    onClose: () => void
}

export const BrandsEditorDialog = ({
    open,
    editing,
    formData,
    isSubmitting,
    onFormChange,
    onPickImage,
    onSubmit,
    onClose,
}: BrandsEditorDialogProps): ReactElement => {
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
                    <DialogTitle>{editing === null ? '新建品牌' : '编辑品牌'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="brand-name">
                            品牌名称 *
                        </label>
                        <Input
                            id="brand-name"
                            value={formData.name}
                            maxLength={128}
                            onChange={(event) => onFormChange({ name: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="brand-image">
                            品牌图片
                        </label>
                        <div className="flex items-center gap-2">
                            <Input
                                id="brand-image"
                                placeholder="http:// 或 https:// 图片地址"
                                value={formData.image}
                                onChange={(event) => onFormChange({ image: event.target.value })}
                            />
                            <Button type="button" variant="outline" onClick={onPickImage}>
                                选择图片
                            </Button>
                        </div>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="brand-desc">
                            品牌简介
                        </label>
                        <Textarea
                            id="brand-desc"
                            rows={3}
                            maxLength={256}
                            value={formData.description}
                            onChange={(event) => onFormChange({ description: event.target.value })}
                        />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="brand-sort">
                                排序
                            </label>
                            <Input
                                id="brand-sort"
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
