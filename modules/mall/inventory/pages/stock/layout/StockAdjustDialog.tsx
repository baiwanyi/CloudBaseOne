/**
 * 盘点调整弹窗：选择 SKU 并填写目标库存与调整原因。
 * 复用约定：表单与提交回调由 StockPage 注入，调整后写入 STOCKTAKE_DIFF 流水。
 * 关键约束：原因必填；目标库存必须为非负整数。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { InventorySkuOption } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import type { AdjustFormData } from '../hook/useStockMutations'
import type { ReactElement } from 'react'

export interface StockAdjustDialogProps {
    open: boolean
    skuOptions: InventorySkuOption[]
    form: AdjustFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<AdjustFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const StockAdjustDialog = ({
    open,
    skuOptions,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: StockAdjustDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-lg">
            <DialogHeader>
                <DialogTitle>盘点调整</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
                <Select
                    value={form.skuId === null ? '' : String(form.skuId)}
                    onValueChange={(next) => {
                        if (next !== null) onFormChange({ skuId: Number(next) })
                    }}
                >
                    <SelectTrigger>
                        <SelectValue placeholder="选择盘点 SKU" />
                    </SelectTrigger>
                    <SelectContent>
                        {skuOptions.map((option) => (
                            <SelectItem key={option.id} value={String(option.id)}>
                                #{option.id} {option.code ?? option.specName}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Input
                    type="number"
                    min={0}
                    placeholder="盘点后库存数量"
                    value={form.stockQty}
                    onChange={(event) => onFormChange({ stockQty: event.target.value })}
                />
                <Input
                    placeholder="调整原因（必填）"
                    value={form.reason}
                    onChange={(event) => onFormChange({ reason: event.target.value })}
                />
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={onClose}>
                        取消
                    </Button>
                    <Button disabled={isSubmitting} onClick={onSubmit}>
                        确认调整
                    </Button>
                </div>
            </div>
        </DialogContent>
    </Dialog>
)
