/**
 * 属性预设值弹窗：查看属性预设值、添加新预设值并移除已有预设值。
 * 复用约定：预设值列表与表单状态由 AttributesPage 注入，新增与删除经回调触发。
 * 关键约束：不直接发请求；提交期间禁用操作按钮；已被商品使用的预设值由后端拒绝删除。
 */
'use client'

import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import type { ProductAttributeItem, ProductAttributeValueItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ValueFormData } from '../Attributes.types'
import type { ReactElement } from 'react'

export interface PresetValuesDialogProps {
    open: boolean
    attribute: ProductAttributeItem | null
    values: ProductAttributeValueItem[]
    valueForm: ValueFormData
    isLoading: boolean
    isPending: boolean
    onFormChange: (patch: Partial<ValueFormData>) => void
    onAdd: () => void
    onRemove: (value: ProductAttributeValueItem) => void
    onClose: () => void
}

export const PresetValuesDialog = ({
    open,
    attribute,
    values,
    valueForm,
    isLoading,
    isPending,
    onFormChange,
    onAdd,
    onRemove,
    onClose,
}: PresetValuesDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-2xl">
            <DialogHeader>
                <DialogTitle>预设值{attribute === null ? '' : ` - ${attribute.name}`}</DialogTitle>
                <DialogDescription>预设值用于在商品编辑时为单选/多选属性提供候选值。</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-4">
                <div className="flex items-end gap-2">
                    <div className="flex flex-1 flex-col gap-1">
                        <span className="text-xs text-muted-foreground">预设值</span>
                        <Input
                            placeholder="请输入预设值"
                            maxLength={256}
                            value={valueForm.value}
                            onChange={(event) => onFormChange({ value: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-xs text-muted-foreground">排序</span>
                        <Input
                            className="w-20"
                            type="number"
                            min={0}
                            value={String(valueForm.sort)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({
                                    sort: Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0,
                                })
                            }}
                        />
                    </div>
                    <Button disabled={isPending || valueForm.value.trim().length === 0} onClick={onAdd}>
                        添加预设值
                    </Button>
                </div>
                {isLoading ? (
                    <div className="flex flex-col gap-2">
                        <Skeleton className="h-8 w-full" />
                        <Skeleton className="h-8 w-full" />
                    </div>
                ) : values.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">暂无预设值</p>
                ) : (
                    <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                        {values.map((value) => (
                            <div
                                key={value.id}
                                className="flex items-center justify-between rounded-lg border px-3 py-2"
                            >
                                <span className="text-sm">{value.value}</span>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={isPending}
                                    onClick={() => onRemove(value)}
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
