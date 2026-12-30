/**
 * 分页条：展示当前页与总页数，提供上一页/下一页切换并禁用越界操作。
 * 复用约定：页码导航与前后按钮取 @components/ui/pagination，由各业务列表页注入页码与回调；
 * 样式合并复用 cn，首尾页或加载中通过 aria-disabled 与指针禁用阻止点击。
 * 关键约束：总页数不超过 1 时不渲染；处于首尾页或加载中时禁用对应按钮，不自行发请求。
 */
'use client'

import { cn } from 'cn'
import {
    Pagination as PaginationNav,
    PaginationContent,
    PaginationItem,
    PaginationNext,
    PaginationPrevious,
} from '@components/ui/pagination'
import type { ReactElement } from 'react'

export interface PaginationProps {
    page: number
    totalPages: number
    isDisabled?: boolean
    onPageChange: (page: number) => void
}

export function Pagination({
    page,
    totalPages,
    isDisabled = false,
    onPageChange,
}: PaginationProps): ReactElement | null {
    if (totalPages <= 1) return null

    const safeTotal = Math.max(1, totalPages)
    const isPrevDisabled = isDisabled || page <= 1
    const isNextDisabled = isDisabled || page >= safeTotal

    const handlePrev = (): void => {
        if (isPrevDisabled) return
        onPageChange(page - 1)
    }
    const handleNext = (): void => {
        if (isNextDisabled) return
        onPageChange(page + 1)
    }

    return (
        <PaginationNav>
            <PaginationContent>
                <PaginationItem>
                    <PaginationPrevious
                        aria-disabled={isPrevDisabled}
                        className={cn(isPrevDisabled && 'pointer-events-none opacity-50')}
                        tooltip="上一页"
                        onClick={handlePrev}
                    />
                </PaginationItem>
                <PaginationItem className="min-w-10 h-10 px-4 mx-4 bg-secondary rounded-full flex justify-center items-center shadow-xs">
                    <span className="text-primary">{page}</span>
                    <span className="text-xs text-muted-foreground px-2 font-light">/</span>
                    <span className="text-xs text-muted-foreground">{safeTotal}</span>
                </PaginationItem>
                <PaginationItem>
                    <PaginationNext
                        aria-disabled={isNextDisabled}
                        className={cn(isNextDisabled && 'pointer-events-none opacity-50')}
                        tooltip="下一页"
                        onClick={handleNext}
                    />
                </PaginationItem>
            </PaginationContent>
        </PaginationNav>
    )
}
