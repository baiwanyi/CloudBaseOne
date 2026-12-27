/**
 * 入库弹窗：选择 SKU 并填写数量、进货单价（元文本）与供应商。
 * 复用约定：表单与提交回调由 StockPage 注入，金额在写 Hook 内转整数分。
 * 关键约束：无业务状态；进货单价为必填，提交中禁用操作。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { InventorySkuOption } from '../../../../../../cloudfunctions/inventory/inventory.contracts'
import type { InboundFormData } from '../hook/useStockMutations'
import type { ReactElement } from 'react'

export interface StockInboundDialogProps {
    open: boolean
    skuOptions: InventorySkuOption[]
    form: InboundFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<InboundFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const StockInboundDialog = ({
    open,
    skuOptions,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: StockInboundDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-lg">
            <DialogHeader>
                <DialogTitle>库存入库</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-3">
                <Select
                    value={form.skuId === null ? '' : String(form.skuId)}
                    onValueChange={(next) => {
                        if (next !== null) onFormChange({ skuId: Number(next) })
                    }}
                >
                    <SelectTrigger>
                        <SelectValue placeholder="选择入库 SKU" />
                    </SelectTrigger>
                    <SelectContent>
                        {skuOptions.map((option) => (
                            <SelectItem key={option.id} value={String(option.id)}>
                                #{option.id} {option.code ?? option.specName}（{option.itemType === 'MATERIAL' ? '物料' : '成品'}）
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Input
                    type="number"
                    min={1}
                    placeholder="入库数量"
                    value={form.quantity}
                    onChange={(event) => onFormChange({ quantity: event.target.value })}
                />
                <Input
                    placeholder="进货单价（元，如 12.50）"
                    value={form.unitCostYuan}
                    onChange={(event) => onFormChange({ unitCostYuan: event.target.value })}
                />
                <Input
                    placeholder="供应商（可选）"
                    value={form.supplier}
                    onChange={(event) => onFormChange({ supplier: event.target.value })}
                />
                <div className="flex justify-end gap-2">
                    <Button variant="outline" onClick={onClose}>
                        取消
                    </Button>
                    <Button disabled={isSubmitting} onClick={onSubmit}>
                        确认入库
                    </Button>
                </div>
            </div>
        </DialogContent>
    </Dialog>
)
