/**
 * SKU 模板编辑弹窗：编辑模板名称、排序与规格组列表。
 * 复用约定：表单状态与回调由 SkuTemplatesPage 注入，不直接发请求。
 * 关键约束：规格组可增删；提交期间禁用按钮并保持弹窗打开。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { ProductSkuTemplateItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { SkuTemplateFormData, TemplateSpecDraft } from '../SkuTemplates.types'
import type { FormEvent, ReactElement } from 'react'

export interface SkuTemplateDialogProps {
    open: boolean
    editing: ProductSkuTemplateItem | null
    formData: SkuTemplateFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<SkuTemplateFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const SkuTemplateDialog = ({
    open,
    editing,
    formData,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: SkuTemplateDialogProps): ReactElement => {
    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSubmit()
    }
    const updateSpec = (index: number, patch: Partial<TemplateSpecDraft>): void => {
        onFormChange({
            specs: formData.specs.map((group, groupIndex) => (groupIndex === index ? { ...group, ...patch } : group)),
        })
    }
    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="max-w-2xl">
                <DialogHeader>
                    <DialogTitle>{editing === null ? '新建 SKU 规格模板' : '编辑 SKU 规格模板'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="grid grid-cols-3 gap-3">
                        <div className="col-span-2 flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="sku-tpl-name">
                                模板名称 *
                            </label>
                            <Input
                                id="sku-tpl-name"
                                maxLength={64}
                                value={formData.name}
                                onChange={(event) => onFormChange({ name: event.target.value })}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="sku-tpl-sort">
                                排序
                            </label>
                            <Input
                                id="sku-tpl-sort"
                                type="number"
                                min={0}
                                value={String(formData.sort)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({ sort: Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0 })
                                }}
                            />
                        </div>
                    </div>
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <span className="text-sm text-muted-foreground">规格组</span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() =>
                                    onFormChange({ specs: [...formData.specs, { name: '', valuesText: '' }] })
                                }
                            >
                                添加规格组
                            </Button>
                        </div>
                        {formData.specs.map((group, index) => (
                            <div key={`tpl-spec-${String(index)}`} className="flex items-end gap-2">
                                <Input
                                    className="w-44"
                                    placeholder="规格名（如：颜色）"
                                    value={group.name}
                                    onChange={(event) => updateSpec(index, { name: event.target.value })}
                                />
                                <Input
                                    placeholder="规格值（逗号分隔，如：红色,蓝色）"
                                    value={group.valuesText}
                                    onChange={(event) => updateSpec(index, { valuesText: event.target.value })}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() =>
                                        onFormChange({
                                            specs: formData.specs.filter((_, itemIndex) => itemIndex !== index),
                                        })
                                    }
                                >
                                    删除
                                </Button>
                            </div>
                        ))}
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
