/**
 * 日志筛选头：按页签切换关键词、IP 与日期筛选输入。
 * 复用约定：由 LoggingPage 注入筛选值与回调，仅承担展示，不发起请求。
 * 关键约束：登录页签仅保留用户名或 IP 筛选；筛选值变更由页面 Hook 重置页码。
 */
'use client'

import { type ReactElement } from 'react'
import { CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import type { LogTabType } from '@packages/contracts'

interface LoggingFilterHeaderProps {
    tab: LogTabType
    keyword: string
    onKeywordChange: (value: string) => void
    ip: string
    onIpChange: (value: string) => void
    startDate: string
    onStartDateChange: (value: string) => void
    endDate: string
    onEndDateChange: (value: string) => void
}

export const LoggingFilterHeader = ({
    tab,
    keyword,
    onKeywordChange,
    ip,
    onIpChange,
    startDate,
    onStartDateChange,
    endDate,
    onEndDateChange,
}: LoggingFilterHeaderProps): ReactElement => (
    <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle>系统日志</CardTitle>
        {tab === 'login' ? (
            <Input
                placeholder="按用户名或 IP 筛选"
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value.trim())}
                className="w-52"
            />
        ) : (
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    placeholder="模块/动作/消息关键词"
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value.trim())}
                    className="w-48"
                />
                <Input
                    placeholder="IP 精确匹配"
                    value={ip}
                    onChange={(event) => onIpChange(event.target.value.trim())}
                    className="w-36"
                />
                <Input
                    type="date"
                    aria-label="开始日期"
                    value={startDate}
                    onChange={(event) => onStartDateChange(event.target.value)}
                    className="w-36"
                />
                <Input
                    type="date"
                    aria-label="结束日期"
                    value={endDate}
                    onChange={(event) => onEndDateChange(event.target.value)}
                    className="w-36"
                />
            </div>
        )}
    </CardHeader>
)
