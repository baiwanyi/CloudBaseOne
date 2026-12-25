/**
 * 统一下单弹窗：仅填写订单 ID 与渠道，金额由服务端从订单重算。
 * 复用约定：表单状态与回调由 PaymentsPage 注入，不直接发请求。
 * 关键约束：不提供金额输入，防止前端篡改交易金额。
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type { UnifiedOrderFormData } from '../Payments.types'
import type { FormEvent, ReactElement } from 'react'

export interface UnifiedOrderDialogProps {
    open: boolean
    form: UnifiedOrderFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<UnifiedOrderFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const UnifiedOrderDialog = ({
    open,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: UnifiedOrderDialogProps): ReactElement => {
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
                    <DialogTitle>统一下单</DialogTitle>
                    <DialogDescription>金额由服务端按订单重算，前端不传金额与支付凭证。</DialogDescription>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="payment-order-id">
                            订单 ID *
                        </label>
                        <Input
                            id="payment-order-id"
                            type="number"
                            min={1}
                            value={form.orderId === null ? '' : String(form.orderId)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({ orderId: Number.isInteger(value) && value > 0 ? value : null })
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">支付渠道</span>
                        <Select
                            value={form.channel}
                            onValueChange={(next) => {
                                if (next === null) return
                                onFormChange({ channel: next as 'WECHAT' | 'ALIPAY' })
                            }}
                        >
                            <SelectTrigger className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="WECHAT">微信支付</SelectItem>
                                <SelectItem value="ALIPAY">支付宝</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            生成支付单
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
