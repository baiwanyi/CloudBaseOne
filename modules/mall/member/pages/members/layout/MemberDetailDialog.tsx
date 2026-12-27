/**
 * 会员详情弹窗：展示会员资料、三条账本余额汇总与分账本流水。
 * 复用约定：详情与流水数据由 MembersPage 注入，不直接发请求；分页复用 PaginationBar。
 * 关键约束：无业务状态；流水按 kind 分支渲染对应列，金额统一整数分格式化。
 */
'use client'

import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { MemberLedgerView } from '../Members.types'
import type { ReactElement } from 'react'
import {
    MEMBER_LEDGER_KIND_LABELS,
    MEMBER_STATUS_LABELS,
    type MemberDetail,
    type MemberLedgerKind,
} from '../../../../../../cloudfunctions/member/member.contracts'
import {
    MEMBER_GROWTH_TYPE_LABELS,
    MEMBER_POINT_TYPE_LABELS,
    MEMBER_WALLET_TYPE_LABELS,
    formatEpochMs,
    formatSignedCents,
} from '../Members.types'

const LEDGER_KINDS: readonly MemberLedgerKind[] = ['growth', 'point', 'wallet']

export interface MemberDetailDialogProps {
    open: boolean
    detail: MemberDetail | null
    isLoading: boolean
    ledgerKind: MemberLedgerKind
    ledgerView: MemberLedgerView | null
    isLedgerLoading: boolean
    ledgerPage: number
    ledgerTotalPages: number
    onLedgerKindChange: (kind: MemberLedgerKind) => void
    onLedgerPageChange: (page: number) => void
    onClose: () => void
}

/** 按账本类型渲染流水表格：内部辅助组件不对外导出 */
function LedgerTable({ view }: { view: MemberLedgerView }): ReactElement {
    if (view.kind === 'growth') {
        const rows = view.result.items
        if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">暂无成长值流水</p>
        return (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>时间</TableHead>
                        <TableHead>类型</TableHead>
                        <TableHead>变动</TableHead>
                        <TableHead>变动前</TableHead>
                        <TableHead>变动后</TableHead>
                        <TableHead>订单</TableHead>
                        <TableHead>操作人</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.id}>
                            <TableCell className="whitespace-nowrap text-xs">{formatEpochMs(row.createdAt)}</TableCell>
                            <TableCell>{MEMBER_GROWTH_TYPE_LABELS[row.type]}</TableCell>
                            <TableCell>{row.changeAmount}</TableCell>
                            <TableCell>{row.beforeAmount}</TableCell>
                            <TableCell>{row.afterAmount}</TableCell>
                            <TableCell>{row.orderId ?? '-'}</TableCell>
                            <TableCell className="text-xs">{row.operator ?? '-'}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )
    }
    if (view.kind === 'point') {
        const rows = view.result.items
        if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">暂无积分流水</p>
        return (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead>时间</TableHead>
                        <TableHead>类型</TableHead>
                        <TableHead>变动</TableHead>
                        <TableHead>变动前</TableHead>
                        <TableHead>变动后</TableHead>
                        <TableHead>有效期至</TableHead>
                        <TableHead>订单</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((row) => (
                        <TableRow key={row.id}>
                            <TableCell className="whitespace-nowrap text-xs">{formatEpochMs(row.createdAt)}</TableCell>
                            <TableCell>{MEMBER_POINT_TYPE_LABELS[row.type]}</TableCell>
                            <TableCell>{row.changeAmount}</TableCell>
                            <TableCell>{row.beforeAmount}</TableCell>
                            <TableCell>{row.afterAmount}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">
                                {formatEpochMs(row.validUntil)}
                            </TableCell>
                            <TableCell>{row.orderId ?? '-'}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )
    }
    const rows = view.result.items
    if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">暂无储值流水</p>
    return (
        <Table>
            <TableHeader>
                <TableRow>
                    <TableHead>时间</TableHead>
                    <TableHead>类型</TableHead>
                    <TableHead>本金变动</TableHead>
                    <TableHead>赠送变动</TableHead>
                    <TableHead>本金余额</TableHead>
                    <TableHead>赠送余额</TableHead>
                    <TableHead>订单</TableHead>
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map((row) => (
                    <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs">{formatEpochMs(row.createdAt)}</TableCell>
                        <TableCell>{MEMBER_WALLET_TYPE_LABELS[row.type]}</TableCell>
                        <TableCell>{formatSignedCents(row.amountCents)}</TableCell>
                        <TableCell>{formatSignedCents(row.bonusAmountCents)}</TableCell>
                        <TableCell>¥{formatCentsToYuan(row.afterBalanceCents)}</TableCell>
                        <TableCell>¥{formatCentsToYuan(row.afterBonusCents)}</TableCell>
                        <TableCell>{row.orderId ?? '-'}</TableCell>
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    )
}

export const MemberDetailDialog = ({
    open,
    detail,
    isLoading,
    ledgerKind,
    ledgerView,
    isLedgerLoading,
    ledgerPage,
    ledgerTotalPages,
    onLedgerKindChange,
    onLedgerPageChange,
    onClose,
}: MemberDetailDialogProps): ReactElement => (
    <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
            if (!nextOpen) onClose()
        }}
    >
        <DialogContent className="max-w-4xl">
            <DialogHeader>
                <DialogTitle>会员详情{detail === null ? '' : ` - ${detail.item.nickname || detail.item.openidMasked}`}</DialogTitle>
                <DialogDescription>
                    {detail === null
                        ? ''
                        : `${MEMBER_STATUS_LABELS[detail.item.status]} · 建档于 ${formatEpochMs(detail.item.createdAt)}`}
                </DialogDescription>
            </DialogHeader>
            {isLoading ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </div>
            ) : detail === null ? (
                <p className="py-4 text-center text-sm text-muted-foreground">暂无会员详情</p>
            ) : (
                <div className="flex flex-col gap-4">
                    <div className="grid gap-2 text-sm md:grid-cols-2">
                        <span>会员 ID：{detail.item.id}</span>
                        <span>openid：{detail.item.openidMasked}</span>
                        <span>昵称：{detail.item.nickname.length > 0 ? detail.item.nickname : '-'}</span>
                        <span>生日：{detail.item.birthday ?? '-'}</span>
                        <span>unionId：{detail.item.unionId ?? '-'}</span>
                        <span>更新时间：{formatEpochMs(detail.item.updatedAt)}</span>
                    </div>
                    <div className="grid gap-2 rounded-md border p-3 text-sm md:grid-cols-4">
                        <span>成长值：{detail.balance.growthAmount}</span>
                        <span>积分：{detail.balance.pointAmount}</span>
                        <span>储值本金：¥{formatCentsToYuan(detail.balance.balanceCents)}</span>
                        <span>储值赠送：¥{formatCentsToYuan(detail.balance.bonusBalanceCents)}</span>
                    </div>
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between">
                            <Select
                                value={ledgerKind}
                                onValueChange={(next) => {
                                    if (next === null) return
                                    if (next === 'growth' || next === 'point' || next === 'wallet') {
                                        onLedgerKindChange(next)
                                    }
                                }}
                            >
                                <SelectTrigger className="w-32">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {LEDGER_KINDS.map((kind) => (
                                        <SelectItem key={kind} value={kind}>
                                            {MEMBER_LEDGER_KIND_LABELS[kind]}流水
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Button variant="outline" size="sm" onClick={onClose}>
                                关闭
                            </Button>
                        </div>
                        {isLedgerLoading ? (
                            <div className="flex flex-col gap-2">
                                <Skeleton className="h-8 w-full" />
                                <Skeleton className="h-8 w-full" />
                            </div>
                        ) : ledgerView === null ? (
                            <p className="py-6 text-center text-sm text-muted-foreground">暂无流水</p>
                        ) : (
                            <LedgerTable view={ledgerView} />
                        )}
                        <PaginationBar
                            page={ledgerPage}
                            totalPages={ledgerTotalPages}
                            isDisabled={isLedgerLoading}
                            onPageChange={onLedgerPageChange}
                        />
                    </div>
                </div>
            )}
        </DialogContent>
    </Dialog>
)
