/**
 * 日志分页条：展示总条数与当前页并支持前后翻页。
 * 复用约定：由 LoggingPage 注入页码、总页数与翻页回调，纯展示与事件透传。
 * 关键约束：首页禁用上一页，末页禁用下一页。
 */
'use client'

import { type ReactElement } from 'react'
import { Button } from '@components/ui/button'

interface LoggingPaginationProps {
    page: number
    total: number
    totalPages: number
    onPageChange: (page: number) => void
}

export const LoggingPagination = ({ page, total, totalPages, onPageChange }: LoggingPaginationProps): ReactElement => (
    <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">
            共 {total} 条，第 {page} / {totalPages} 页
        </span>
        <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>
                上一页
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>
                下一页
            </Button>
        </div>
    </div>
)
