/**
 * 新建订单弹窗：填写 SKU ID、数量与收货信息，提交时联动校验库存并扣减。
 * 复用约定：表单状态与回调由 OrdersPage 注入，不直接发请求。
 * 关键约束：提交期间禁用按钮；订单号由服务端生成并作为库存扣减幂等键。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { OrderFormData } from '../Orders.types'
import type { FormEvent, ReactElement } from 'react'

export interface OrderCreateDialogProps {
    open: boolean
    form: OrderFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<OrderFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const OrderCreateDialog = ({
    open,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: OrderCreateDialogProps): ReactElement => {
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
                    <DialogTitle>新建订单</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="grid grid-cols-2 gap-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="order-sku-id">
                                SKU ID *
                            </label>
                            <Input
                                id="order-sku-id"
                                type="number"
                                min={1}
                                value={form.skuId === null ? '' : String(form.skuId)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({
                                        skuId: Number.isInteger(value) && value > 0 ? value : null,
                                    })
                                }}
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <label className="text-sm text-muted-foreground" htmlFor="order-quantity">
                                购买数量 *
                            </label>
                            <Input
                                id="order-quantity"
                                type="number"
                                min={1}
                                value={String(form.quantity)}
                                onChange={(event) => {
                                    const value = Number(event.target.value)
                                    onFormChange({ quantity: Number.isInteger(value) && value > 0 ? value : 1 })
                                }}
                            />
                        </div>
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="order-receiver">
                            收货人 *
                        </label>
                        <Input
                            id="order-receiver"
                            value={form.receiverName}
                            onChange={(event) => onFormChange({ receiverName: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="order-phone">
                            收货手机号 *
                        </label>
                        <Input
                            id="order-phone"
                            value={form.receiverPhone}
                            onChange={(event) => onFormChange({ receiverPhone: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="order-addr">
                            收货地址 *
                        </label>
                        <Input
                            id="order-addr"
                            value={form.receiverAddr}
                            onChange={(event) => onFormChange({ receiverAddr: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="order-remark">
                            备注
                        </label>
                        <Input
                            id="order-remark"
                            value={form.remark}
                            onChange={(event) => onFormChange({ remark: event.target.value })}
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            创建并扣减库存
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
