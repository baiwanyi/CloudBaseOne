/**
 * 分页条：展示当前页与总页数，提供上一页/下一页切换并禁用越界操作。
 * 复用约定：仅接收页码与回调，由各业务列表页注入；按钮沿用 @components/ui/button。
 * 关键约束：总页数至少为 1；处于首尾页或加载中时禁用对应按钮，不自行发请求。
 */
'use client'

import { Button } from '@components/ui/button'
import type { ReactElement } from 'react'

export interface PaginationBarProps {
    page: number
    totalPages: number
    isDisabled?: boolean
    onPageChange: (page: number) => void
}

export function PaginationBar({
    page,
    totalPages,
    isDisabled = false,
    onPageChange,
}: PaginationBarProps): ReactElement {
    const safeTotal = Math.max(1, totalPages)
    const handlePrev = (): void => {
        if (page > 1) onPageChange(page - 1)
    }
    const handleNext = (): void => {
        if (page < safeTotal) onPageChange(page + 1)
    }
    return (
        <div className="flex items-center justify-end gap-2 text-sm text-muted-foreground">
            <Button variant="outline" size="sm" disabled={isDisabled || page <= 1} onClick={handlePrev}>
                上一页
            </Button>
            <span>
                第 {page} / {safeTotal} 页
            </span>
            <Button variant="outline" size="sm" disabled={isDisabled || page >= safeTotal} onClick={handleNext}>
                下一页
            </Button>
        </div>
    )
}
