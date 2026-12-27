/**
 * 代理商商品范围表格：展示代理商、范围类型、引用与佣金比例，承载筛选与增删操作。
 * 复用约定：数据与回调由 DistributionPage 注入，删除经二次确认按钮触发。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮。
 */
'use client'

import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import type { AgentScopeItem } from '../../../../../../cloudfunctions/agent/agent.contracts'
import type { ReactElement } from 'react'
import { SCOPE_TYPE_LABELS } from '../AgentScopes.types'

export interface AgentScopesTableProps {
    rows: AgentScopeItem[]
    isLoading: boolean
    isMutating: boolean
    agentId: number | null
    onAgentIdChange: (agentId: number | null) => void
    onEdit: (item: AgentScopeItem) => void
    onDelete: (item: AgentScopeItem) => void
}

export const AgentScopesTable = ({
    rows,
    isLoading,
    isMutating,
    agentId,
    onAgentIdChange,
    onEdit,
    onDelete,
}: AgentScopesTableProps): ReactElement => (
    <div className="flex flex-col gap-3">
        <Input
            className="max-w-48"
            type="number"
            min={1}
            placeholder="按代理商 ID 筛选"
            value={agentId === null ? '' : String(agentId)}
            onChange={(event) => {
                const value = Number(event.target.value)
                onAgentIdChange(Number.isInteger(value) && value > 0 ? value : null)
            }}
        />
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">暂无代理商商品范围</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-28">代理商 ID</TableHead>
                        <TableHead className="w-28">范围类型</TableHead>
                        <TableHead>引用</TableHead>
                        <TableHead className="w-32">佣金比例</TableHead>
                        <TableHead className="w-40">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((item) => (
                        <TableRow key={item.id}>
                            <TableCell>{item.agentId}</TableCell>
                            <TableCell>{SCOPE_TYPE_LABELS[item.type]}</TableCell>
                            <TableCell>{item.refCode ?? item.refId ?? '-'}</TableCell>
                            <TableCell>{item.commissionRate}</TableCell>
                            <TableCell>
                                <div className="flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        disabled={isMutating}
                                        onClick={() => onEdit(item)}
                                    >
                                        编辑
                                    </Button>
                                    <DeleteConfirmButton
                                        tooltip={`删除范围 ${String(item.id)}`}
                                        title="删除代理商商品范围"
                                        description="确定移除此代理商商品范围？已创建的订单不受影响。"
                                        onConfirm={() => onDelete(item)}
                                        props={{ disabled: isMutating }}
                                    />
                                </div>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
