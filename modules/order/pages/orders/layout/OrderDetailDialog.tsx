/**
 * 订单详情弹窗：展示订单信息、明细行与代理商佣金记录。
 * 复用约定：详情数据与关闭回调由 OrdersPage 注入，不直接发请求。
 * 关键约束：无业务状态；详情加载中显示骨架。
 */
'use client'

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { ORDER_STATUS_LABELS } from '@packages/shared-types/order'
import { formatCentsToYuan } from '@packages/shared-utils/amount'
import type { OrderDetail } from '../../../order.contracts'
import type { ReactElement } from 'react'

export interface OrderDetailDialogProps {
    open: boolean
    detail: OrderDetail | null
    isLoading: boolean
    onClose: () => void
}

export const OrderDetailDialog = ({ open, detail, isLoading, onClose }: OrderDetailDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-3xl">
            <DialogHeader>
                <DialogTitle>订单详情{detail === null ? '' : ` - ${detail.orderNo}`}</DialogTitle>
                <DialogDescription>
                    {detail === null ? '' : `${ORDER_STATUS_LABELS[detail.status]} · 创建于 ${detail.createdAt}`}
                </DialogDescription>
            </DialogHeader>
            {isLoading ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </div>
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无订单详情</p>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="grid gap-2 text-sm md:grid-cols-2">
                        <span>订单总额：¥{formatCentsToYuan(detail.totalAmountCents)}</span>
                        <span>实付金额：¥{formatCentsToYuan(detail.paidAmountCents)}</span>
                        <span>
                            收货人：{detail.receiverName}（{detail.receiverPhone}）
                        </span>
                        <span>收货地址：{detail.receiverAddr}</span>
                        <span>场景 ID：{detail.sceneId ?? '-'}</span>
                        <span>代理商 ID：{detail.agentId ?? '-'}</span>
                        {detail.agentSale !== null && (
                            <span className="md:col-span-2">
                                佣金记录：比例 {detail.agentSale.commissionRate} · 金额 ¥{formatCentsToYuan(detail.agentSale.commissionCents)}（
                                {detail.agentSale.status === 0
                                    ? '待结算'
                                    : detail.agentSale.status === 1
                                      ? '已结算'
                                      : '已作废'}
                                ）
                            </span>
                        )}
                        {detail.remark !== null && detail.remark.length > 0 && (
                            <span className="md:col-span-2">备注：{detail.remark}</span>
                        )}
                    </div>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>商品</TableHead>
                                <TableHead>规格</TableHead>
                                <TableHead>单价</TableHead>
                                <TableHead>数量</TableHead>
                                <TableHead>小计</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {detail.items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>{item.spuTitle}</TableCell>
                                    <TableCell>{item.skuName}</TableCell>
                                    <TableCell>¥{formatCentsToYuan(item.priceCents)}</TableCell>
                                    <TableCell>{item.quantity}</TableCell>
                                    <TableCell>¥{formatCentsToYuan(item.totalCents)}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </div>
            )}
        </DialogContent>
    </Dialog>
)
