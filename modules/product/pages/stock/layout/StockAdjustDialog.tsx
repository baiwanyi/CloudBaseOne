/**
 * 库存操作弹窗：选择入库或手动调整并填写数量与备注。
 * 复用约定：表单状态与回调由 StockPage 注入，数量单位与校验规则在写操作 Hook 中执行。
 * 关键约束：不直接发请求；提交期间禁用按钮；调整模式允许负数量，入库要求正数。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { StockOpFormData, StockOpMode } from '../Stock.types'
import type { FormEvent, ReactElement } from 'react'

export interface StockAdjustDialogProps {
    open: boolean
    form: StockOpFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<StockOpFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const StockAdjustDialog = ({
    open,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: StockAdjustDialogProps): ReactElement => {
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
                    <DialogTitle>入库 / 调整库存</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">操作类型</span>
                        <Select
                            value={form.mode}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ mode: next as StockOpMode })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="in">入库（增加库存）</SelectItem>
                                <SelectItem value="adjust">手动调整（正数增加 / 负数减少）</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="stock-op-qty">
                            {form.mode === 'in' ? '入库数量 *' : '调整数量 *'}
                        </label>
                        <Input
                            id="stock-op-qty"
                            type="number"
                            step={1}
                            min={form.mode === 'in' ? 1 : undefined}
                            value={String(form.quantity)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({ quantity: Number.isFinite(value) ? Math.trunc(value) : 0 })
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="stock-op-remark">
                            备注
                        </label>
                        <Input
                            id="stock-op-remark"
                            maxLength={255}
                            value={form.remark}
                            onChange={(event) => onFormChange({ remark: event.target.value })}
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            确定
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
