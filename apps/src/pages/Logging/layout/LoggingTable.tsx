/**
 * 日志表格：按页签渲染登录流水或系统日志，并展示加载、空态与分页。
 * 复用约定：由 LoggingPage 注入列表、筛选头与详情回调，页签、类型文案与时间格式化复用 Logging.types；
 * 卡片、列渲染、三态与分页复用 @packages/components/DataTable。
 * 关键约束：仅展示服务端白名单 DTO，不直接访问数据库；详情入口只对系统日志开放。
 */
'use client'

import { Tabs, TabsList, TabsTrigger } from '@components/ui/tabs'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { DataTable, DataTableAction, DataTableDescription, DataTableTitle } from '@packages/components/DataTable'
import type { Column } from '@packages/components/DataTable'
import type { LogTabType, LoginLogDto, OperationLogDto } from '@packages/contracts'
import type { ReactElement, ReactNode } from 'react'
import { formatLogTime, isLoginLog, LOG_TABS, LOG_TYPE_LABELS } from '../Logging.types'

type LogRow = OperationLogDto | LoginLogDto

interface LoggingTableProps {
    tab: LogTabType
    filterHeader?: ReactNode
    list: readonly OperationLogDto[] | readonly LoginLogDto[]
    isLoading: boolean
    page?: number
    totalPages?: number
    onPageChange?: (page: number) => void
    onTabChange: (tab: LogTabType) => void
    onOpenDetail: (id: number) => void
}

export const LoggingTable = ({
    tab,
    filterHeader,
    list,
    isLoading,
    page,
    totalPages,
    onPageChange,
    onTabChange,
    onOpenDetail,
}: LoggingTableProps): ReactElement => {
    const handleTabValueChange = (value: string): void => {
        const nextTab = LOG_TABS.find((item) => item.key === value)?.key
        if (nextTab !== undefined) onTabChange(nextTab)
    }

    const loginColumns: Column<LogRow>[] = [
        {
            key: 'createdAt',
            header: '时间',
            render: (row) => (isLoginLog(row) ? formatLogTime(String(row.createdAt)) : '-'),
        },
        {
            key: 'userName',
            header: '用户名',
            render: (row) => (isLoginLog(row) && row.userName.length > 0 ? row.userName : '-'),
        },
        {
            key: 'ip',
            header: 'IP',
            render: (row) => (isLoginLog(row) ? (row.ip ?? '-') : '-'),
        },
        {
            key: 'loginType',
            header: '登录方式',
            render: (row) => (isLoginLog(row) ? (row.loginType === 'WECHAT' ? '微信' : '密码') : '-'),
        },
        {
            key: 'status',
            header: '状态',
            render: (row) =>
                isLoginLog(row) ? (
                    <Badge variant={row.status === 'SUCCESS' ? 'default' : 'destructive'}>
                        {row.status === 'SUCCESS' ? '成功' : '失败'}
                    </Badge>
                ) : null,
        },
        {
            key: 'failureReason',
            header: '失败原因',
            className: 'max-w-48 truncate',
            render: (row) => (isLoginLog(row) ? (row.failureReason ?? '-') : '-'),
        },
    ]

    const operationColumns: Column<LogRow>[] = [
        {
            key: 'createdAt',
            header: '时间',
            className: 'whitespace-nowrap text-xs',
            render: (row) => (isLoginLog(row) ? '-' : formatLogTime(row.createdAt)),
        },
        {
            key: 'type',
            header: '类型',
            render: (row) =>
                isLoginLog(row) ? null : (
                    <Badge variant={row.type === 'error' ? 'destructive' : 'secondary'}>
                        {LOG_TYPE_LABELS[row.type]}
                    </Badge>
                ),
        },
        {
            key: 'moduleAction',
            header: '模块 / 动作',
            className: 'font-mono text-xs',
            render: (row) =>
                isLoginLog(row) ? '-' : `${row.module || '-'}${row.action.length > 0 ? ` / ${row.action}` : ''}`,
        },
        {
            key: 'targetId',
            header: '对象',
            className: 'text-xs',
            render: (row) => (isLoginLog(row) ? '-' : (row.targetId ?? '-')),
        },
        {
            key: 'operator',
            header: '操作人',
            className: 'text-xs',
            render: (row) => (isLoginLog(row) ? '-' : (row.userName ?? row.userId ?? '-')),
        },
        {
            key: 'ip',
            header: 'IP',
            className: 'text-xs',
            render: (row) => (isLoginLog(row) ? '-' : (row.ip ?? '-')),
        },
        {
            key: 'message',
            header: '摘要',
            className: 'max-w-48 truncate text-xs',
            render: (row) => (isLoginLog(row) ? '-' : row.message.length > 0 ? row.message : '-'),
        },
        {
            key: 'actions',
            header: '操作',
            render: (row) =>
                isLoginLog(row) ? null : (
                    <Button variant="outline" size="sm" onClick={() => onOpenDetail(row.id)}>
                        详情
                    </Button>
                ),
        },
    ]

    return (
        <DataTable<LogRow>
            columns={tab === 'login' ? loginColumns : operationColumns}
            data={list}
            rowKey={(row) => (isLoginLog(row) ? `login-${row.id}` : `log-${row.id}`)}
            isLoading={isLoading}
            emptyText="暂无日志"
            page={page}
            totalPages={totalPages}
            onPageChange={onPageChange}
        >
            <DataTableTitle>系统日志</DataTableTitle>
            <DataTableAction className="self-center">{filterHeader}</DataTableAction>
            <DataTableDescription className="col-span-full pb-2">
                <Tabs value={tab} onValueChange={handleTabValueChange}>
                    <TabsList>
                        {LOG_TABS.map((item) => (
                            <TabsTrigger key={item.key} value={item.key}>
                                {item.label}
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
            </DataTableDescription>
        </DataTable>
    )
}
