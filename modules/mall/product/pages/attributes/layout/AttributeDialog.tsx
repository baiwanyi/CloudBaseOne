/**
 * 属性定义编辑弹窗：编辑所属分组、名称、输入类型、必填、排序、状态与备注。
 * 复用约定：分组候选取自 AttributesPage 传入的分组列表，表单与回调由页面注入。
 * 关键约束：关闭时由调用方清理错误信息；提交期间禁用按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Textarea } from '@components/ui/textarea'
import type { ProductAttributeGroupItem, ProductAttributeItem, ProductInputType } from '../../../../../../cloudfunctions/product/product.contracts'
import type { AttributeFormData } from '../Attributes.types'
import type { FormEvent, ReactElement } from 'react'
import { INPUT_TYPE_LABELS } from '../../../utils'

export interface AttributeDialogProps {
    open: boolean
    editing: ProductAttributeItem | null
    formData: AttributeFormData
    groups: ProductAttributeGroupItem[]
    isSubmitting: boolean
    onFormChange: (patch: Partial<AttributeFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

const INPUT_TYPES: readonly ProductInputType[] = ['input', 'single', 'multi']

export const AttributeDialog = ({
    open,
    editing,
    formData,
    groups,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: AttributeDialogProps): ReactElement => {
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
                    <DialogTitle>{editing === null ? '新建属性定义' : '编辑属性定义'}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">所属分组 *</span>
                        <Select
                            value={formData.groupId > 0 ? String(formData.groupId) : undefined}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ groupId: Number(next) })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue placeholder="请选择分组" />
                            </SelectTrigger>
                            <SelectContent>
                                {groups.map((group) => (
                                    <SelectItem key={group.id} value={String(group.id)}>
                                        {group.name}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="attr-name">
                            属性名称 *
                        </label>
                        <Input
                            id="attr-name"
                            value={formData.name}
                            maxLength={128}
                            onChange={(event) => onFormChange({ name: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">输入类型</span>
                        <Select
                            value={formData.inputType}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ inputType: next as ProductInputType })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                {INPUT_TYPES.map((type) => (
                                    <SelectItem key={type} value={type}>
                                        {INPUT_TYPE_LABELS[type]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="attr-remark">
                            备注
                        </label>
                        <Textarea
                            id="attr-remark"
                            rows={2}
                            maxLength={255}
                            value={formData.remark}
                            onChange={(event) => onFormChange({ remark: event.target.value })}
                        />
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="attr-sort">
                                排序
                            </label>
                            <Input
                                id="attr-sort"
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
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">必填</span>
                            <label className="flex h-8 items-center gap-2 text-sm">
                                <Checkbox
                                    checked={formData.isRequired}
                                    onCheckedChange={(checked) => onFormChange({ isRequired: checked === true })}
                                />
                                <span>必填</span>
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
