/**
 * 退款申请弹窗：填写支付单 ID、退款金额（分）与原因。
 * 复用约定：表单状态与回调由 RefundsPage 注入，不直接发请求。
 * 关键约束：累计金额与月度次数由服务端校验；申请人与审批人必须不同账号。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { RefundApplyFormData } from '../hook/useRefundsMutations'
import type { FormEvent, ReactElement } from 'react'

export interface RefundApplyDialogProps {
    open: boolean
    form: RefundApplyFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<RefundApplyFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const RefundApplyDialog = ({
    open,
    form,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: RefundApplyDialogProps): ReactElement => {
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
                    <DialogTitle>申请退款</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="refund-payment-id">
                            支付单 ID *
                        </label>
                        <Input
                            id="refund-payment-id"
                            type="number"
                            min={1}
                            value={form.paymentId === null ? '' : String(form.paymentId)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({ paymentId: Number.isInteger(value) && value > 0 ? value : null })
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="refund-amount">
                            退款金额（分）*
                        </label>
                        <Input
                            id="refund-amount"
                            type="number"
                            min={1}
                            value={String(form.amountCents)}
                            onChange={(event) => {
                                const value = Number(event.target.value)
                                onFormChange({ amountCents: Number.isInteger(value) && value > 0 ? value : 0 })
                            }}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="refund-reason">
                            退款原因 *
                        </label>
                        <Textarea
                            id="refund-reason"
                            rows={3}
                            value={form.reason}
                            onChange={(event) => onFormChange({ reason: event.target.value })}
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            取消
                        </Button>
                        <Button type="submit" disabled={isSubmitting}>
                            提交申请
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
