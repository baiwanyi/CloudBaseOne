/**
 * 分类/标签常用项网格：三列按钮展示过滤后的候选，空态按原因区分文案。
 * 复用约定：选项来自 TermSelector 的过滤结果，选中态经 aria-pressed 暴露给辅助技术；
 * 点击已选项仍回传同一 value，由父级决定取消选择。
 * 关键约束：组件不持有选择状态；totalCount 为过滤前总数，用于区分「无候选」与「搜索无匹配」。
 */
'use client'

import { cn } from 'cn'
import type { TermOption } from '../termOption'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface TermOptionGridProps {
    readonly options: readonly TermOption[]
    readonly totalCount: number
    readonly selectedSet: ReadonlySet<string>
    readonly emptyText: string
    readonly onToggle: (value: string) => void
    readonly t: EditorTranslate
}

export function TermOptionGrid({
    options,
    totalCount,
    selectedSet,
    emptyText,
    onToggle,
    t,
}: TermOptionGridProps): ReactElement {
    if (options.length === 0) {
        return (
            <p className="px-1 py-2 text-center text-xs text-muted-foreground">
                {totalCount === 0 ? emptyText : t('content.editor.taxonomyNoMatch')}
            </p>
        )
    }
    return (
        <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5">
            {options.map((option) => {
                const isSelected = selectedSet.has(option.value)
                return (
                    <button
                        key={option.value}
                        type="button"
                        aria-pressed={isSelected}
                        className={cn(
                            'h-7 w-full truncate rounded-full border px-2 text-xs font-medium transition-colors',
                            isSelected
                                ? 'border-primary bg-primary/10 text-primary'
                                : 'border-border bg-secondary/40 text-secondary-foreground hover:bg-secondary',
                        )}
                        onClick={() => onToggle(option.value)}
                    >
                        {option.label}
                    </button>
                )
            })}
        </div>
    )
}
