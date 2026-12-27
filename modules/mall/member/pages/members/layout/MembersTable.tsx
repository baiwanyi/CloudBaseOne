/**
 * 会员列表表格：展示会员 ID、脱敏 openid、昵称、状态、生日与创建时间，并承载关键词筛选。
 * 复用约定：数据与回调由 MembersPage 注入，状态标签取自 member.contracts。
 * 关键约束：无请求与业务状态；加载中显示骨架，空列表显示提示文案。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { MemberItem } from '../../../../../../cloudfunctions/member/member.contracts'
import type { ReactElement } from 'react'
import { MEMBER_STATUS_LABELS } from '../../../../../../cloudfunctions/member/member.contracts'
import { formatEpochMs } from '../Members.types'

export interface MembersTableProps {
    rows: MemberItem[]
    isLoading: boolean
    keyword: string
    onKeywordChange: (keyword: string) => void
    onViewDetail: (id: number) => void
}

export const MembersTable = ({
    rows,
    isLoading,
    keyword,
    onKeywordChange,
    onViewDetail,
}: MembersTableProps): ReactElement => (
    <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
            <Input
                className="max-w-56"
                placeholder="搜索 openid 或昵称..."
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value)}
            />
        </div>
        {isLoading ? (
            <div className="flex flex-col gap-2">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
            </div>
        ) : rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">暂无会员</p>
        ) : (
            <Table>
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-16">ID</TableHead>
                        <TableHead>openid</TableHead>
                        <TableHead>昵称</TableHead>
                        <TableHead className="w-24">状态</TableHead>
                        <TableHead className="w-28">生日</TableHead>
                        <TableHead className="w-40">创建时间</TableHead>
                        <TableHead className="w-24">操作</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map((member) => (
                        <TableRow key={member.id}>
                            <TableCell>{member.id}</TableCell>
                            <TableCell className="font-mono text-xs">{member.openidMasked}</TableCell>
                            <TableCell>{member.nickname.length > 0 ? member.nickname : '-'}</TableCell>
                            <TableCell>
                                <Badge variant={member.status === 1 ? 'secondary' : 'destructive'}>
                                    {MEMBER_STATUS_LABELS[member.status]}
                                </Badge>
                            </TableCell>
                            <TableCell>{member.birthday ?? '-'}</TableCell>
                            <TableCell className="whitespace-nowrap text-xs">
                                {formatEpochMs(member.createdAt)}
                            </TableCell>
                            <TableCell>
                                <Button variant="outline" size="sm" onClick={() => onViewDetail(member.id)}>
                                    详情
                                </Button>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        )}
    </div>
)
