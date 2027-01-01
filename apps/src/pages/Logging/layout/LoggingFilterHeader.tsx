/**
 * 日志筛选控件：按页签渲染关键词、IP 与日期筛选输入，由 LoggingTable 放入 DataTableAction 插槽。
 * 复用约定：由 LoggingPage 注入筛选值与回调，仅承担展示，不发起请求。
 * 关键约束：登录页签仅保留用户名或 IP 筛选；筛选值变更由页面 Hook 重置页码。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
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
}: LoggingFilterHeaderProps): ReactElement => {
    const { t } = useTranslation()
    return tab === 'login' ? (
        <Input
            placeholder={t('logging.filter.userOrIp')}
            value={keyword}
            onChange={(event) => onKeywordChange(event.target.value.trim())}
            className="w-52"
        />
    ) : (
        <div className="flex flex-wrap items-center gap-2">
            <Input
                placeholder={t('logging.filter.keyword')}
                value={keyword}
                onChange={(event) => onKeywordChange(event.target.value.trim())}
                className="w-48"
            />
            <Input
                placeholder={t('logging.filter.ip')}
                value={ip}
                onChange={(event) => onIpChange(event.target.value.trim())}
                className="w-36"
            />
            <Input
                type="date"
                aria-label={t('logging.filter.startDate')}
                value={startDate}
                onChange={(event) => onStartDateChange(event.target.value)}
                className="w-36"
            />
            <Input
                type="date"
                aria-label={t('logging.filter.endDate')}
                value={endDate}
                onChange={(event) => onEndDateChange(event.target.value)}
                className="w-36"
            />
        </div>
    )
}
