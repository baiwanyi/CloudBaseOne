/**
 * 订单详情弹窗：展示订单信息、明细、商城金额拆分与运单摘要，并提供浏览器原生商城凭证打印。
 * 复用约定：详情数据与关闭回调由 OrdersPage 注入，不直接发请求；打印由浏览器系统对话框输出。
 * 关键约束：无业务状态；详情加载中显示骨架；凭证仅对 MALL 订单提供且不包含成本与 SKU 编码。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { OrderDetail } from '../../../../../../cloudfunctions/order/order.contracts'
import type { ReactElement } from 'react'
import { ORDER_STATUS_LABELS } from '../../../../../../cloudfunctions/order/order.types'
import { ORDER_CHANNEL_LABELS } from '../Orders.types'

export interface OrderDetailDialogProps {
    open: boolean
    detail: OrderDetail | null
    isLoading: boolean
    onClose: () => void
}

/** 商城订单凭证：仅在浏览器打印时可见，由系统打印对话框输出 PDF 或热敏纸 */
function MallOrderReceipt({ detail }: { readonly detail: OrderDetail }): ReactElement {
    return (
        <div className="mall-order-receipt hidden print:block">
            <h2>商城订单凭证</h2>
            <p>订单号：{detail.orderNo}</p>
            <p>状态：{ORDER_STATUS_LABELS[detail.status]}</p>
            <p>下单时间：{detail.createdAt}</p>
            <p>收货人：{detail.receiverName}</p>
            <p>联系电话：{detail.receiverPhone}</p>
            <p>收货地址：{detail.receiverAddr}</p>
            {detail.delivery?.waybillNo !== null && detail.delivery?.waybillNo !== undefined && (
                <p>运单号：{detail.delivery.waybillNo}</p>
            )}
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
            <p>商品金额：¥{formatCentsToYuan(detail.goodsAmountCents ?? 0)}</p>
            <p>运费：¥{formatCentsToYuan(detail.freightFeeCents ?? 0)}</p>
            <p>合计：¥{formatCentsToYuan(detail.totalAmountCents)}</p>
        </div>
    )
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
                    {detail === null
                        ? ''
                        : `${ORDER_CHANNEL_LABELS[detail.channel ?? 'POS']} · ${ORDER_STATUS_LABELS[detail.status]} · 创建于 ${detail.createdAt}`}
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
                    {detail.channel === 'MALL' && (
                        <div className="flex justify-end">
                            <Button variant="outline" onClick={() => window.print()}>
                                打印商城凭证
                            </Button>
                        </div>
                    )}
                    <div className="grid gap-2 text-sm md:grid-cols-2">
                        <span>订单总额：¥{formatCentsToYuan(detail.totalAmountCents)}</span>
                        <span>实付金额：¥{formatCentsToYuan(detail.paidAmountCents)}</span>
                        {detail.channel === 'MALL' && (
                            <>
                                <span>商品金额：¥{formatCentsToYuan(detail.goodsAmountCents ?? 0)}</span>
                                <span>运费：¥{formatCentsToYuan(detail.freightFeeCents ?? 0)}</span>
                            </>
                        )}
                        <span>
                            收货人：{detail.receiverName}（{detail.receiverPhone}）
                        </span>
                        <span>收货地址：{detail.receiverAddr}</span>
                        <span>场景 ID：{detail.sceneId ?? '-'}</span>
                        <span>代理商 ID：{detail.agentId ?? '-'}</span>
                        {detail.delivery !== null && detail.delivery !== undefined && (
                            <span className="md:col-span-2">
                                运单：{detail.delivery.waybillNo ?? '-'} · 物流商 {detail.delivery.provider} · 状态{' '}
                                {detail.delivery.status}
                            </span>
                        )}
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
                    {detail.channel === 'MALL' && <MallOrderReceipt detail={detail} />}
                </div>
            )}
        </DialogContent>
    </Dialog>
)
