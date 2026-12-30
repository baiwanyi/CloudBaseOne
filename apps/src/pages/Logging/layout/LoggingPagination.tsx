/**
 * 日志分页条：展示总条数与当前页并支持前后翻页。
 * 复用约定：由 LoggingPage 注入页码、总页数与翻页回调，翻页控件复用 @packages/blocks/PaginationBar。
 * 关键约束：首页禁用上一页，末页禁用下一页。
 */
'use client'

import { PaginationBar } from '@packages/blocks/PaginationBar'
import type { ReactElement } from 'react'

interface LoggingPaginationProps {
    page: number
    total: number
    totalPages: number
    onPageChange: (page: number) => void
}

export const LoggingPagination = ({ page, total, totalPages, onPageChange }: LoggingPaginationProps): ReactElement => (
    <div className="flex items-center justify-between gap-4 text-sm">
        <span className="text-muted-foreground">共 {total} 条</span>
        <PaginationBar page={page} totalPages={totalPages} onPageChange={onPageChange} />
    </div>
)
