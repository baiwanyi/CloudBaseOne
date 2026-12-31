/**
 * 分类/标签选择器：以 Popover 承载搜索、添加与常用项按钮网格，触发区展示已选 chips。
 * 复用约定：弹层取 @components/ui/popover，输入与按钮取项目公共组件，文案经 EditorTranslate 注入；
 * 添加表单聚焦在 TermAddForm，常用项网格与空态在 TermOptionGrid，超出 3 个的已选值在触发区汇总为 +n。
 * 关键约束：表单成功提交后关闭添加区，状态随卸载重置；选中/取消不关闭弹层以便连续操作；
 * 移除 chip 需阻止冒泡，避免同时触发弹层打开；空候选仍显示触发区与弹层表单，不渲染额外空态占位。
 */
'use client'

import { IconPlus, IconSearch, IconX } from '@tabler/icons-react'
import { useMemo, useState } from 'react'
import { Input } from '@components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@components/ui/popover'
import { Button } from '@packages/components/Button'
import { TermAddForm } from './TermAddForm'
import { TermOptionGrid } from './TermOptionGrid'
import type { TermOption } from '../termOption'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

/** 已选 chips 的最大展示数：超出部分汇总为 +n，避免触发区撑高 */
const VISIBLE_CHIP_LIMIT = 3

export interface TermSelectorProps {
    readonly label: string
    readonly value: readonly string[]
    readonly options: readonly TermOption[]
    readonly placeholder: string
    readonly emptyText: string
    readonly addLabel: string
    readonly canCreate: boolean
    readonly onChange: (values: string[]) => void
    readonly onCreate: (name: string) => Promise<void>
    readonly t: EditorTranslate
}

export function TermSelector({
    label,
    value,
    options,
    placeholder,
    emptyText,
    addLabel,
    canCreate,
    onChange,
    onCreate,
    t,
}: TermSelectorProps): ReactElement {
    const [isOpen, setIsOpen] = useState(false)
    const [query, setQuery] = useState('')
    const [isAddOpen, setIsAddOpen] = useState(false)

    const labelByValue = useMemo(() => new Map(options.map((option) => [option.value, option.label])), [options])
    const selectedSet = useMemo(() => new Set(value), [value])
    const normalizedQuery = query.trim().toLowerCase()
    const visibleOptions = useMemo(
        () => options.filter((option) => option.label.toLowerCase().includes(normalizedQuery)),
        [options, normalizedQuery],
    )
    const visibleValues = value.slice(0, VISIBLE_CHIP_LIMIT)
    const hiddenCount = value.length - visibleValues.length

    const handleOpenChange = (nextOpen: boolean): void => {
        setIsOpen(nextOpen)
        if (!nextOpen) return
        setQuery('')
        setIsAddOpen(false)
    }

    const handleToggle = (optionValue: string): void => {
        onChange(selectedSet.has(optionValue) ? value.filter((item) => item !== optionValue) : [...value, optionValue])
    }

    const handleRemove = (optionValue: string): void => {
        onChange(value.filter((item) => item !== optionValue))
    }

    const handleStartAdd = (): void => {
        setIsAddOpen(true)
    }

    const handleCloseAdd = (): void => {
        setIsAddOpen(false)
    }

    return (
        <Popover open={isOpen} onOpenChange={handleOpenChange}>
            <div className="relative flex min-h-8 w-full items-center rounded-lg border border-input bg-transparent text-sm transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
                <PopoverTrigger
                    render={
                        <button
                            type="button"
                            aria-label={label}
                            className="absolute inset-0 z-0 cursor-pointer rounded-lg outline-none"
                        />
                    }
                />
                <div className="pointer-events-none relative z-10 flex min-h-8 w-full flex-wrap items-center gap-1 px-1.5 py-1">
                    {visibleValues.map((selectedValue) => {
                        const optionLabel = labelByValue.get(selectedValue) ?? selectedValue
                        return (
                            <span
                                key={selectedValue}
                                className="flex h-5.25 items-center gap-1 rounded-sm bg-primary/10 px-1.5 text-xs font-medium text-primary"
                            >
                                <span className="max-w-24 truncate">{optionLabel}</span>
                                <button
                                    type="button"
                                    aria-label={t('content.editor.taxonomy.remove', { name: optionLabel })}
                                    className="pointer-events-auto rounded-sm text-primary/70 hover:text-destructive"
                                    onClick={() => handleRemove(selectedValue)}
                                >
                                    <IconX className="size-3" aria-hidden="true" />
                                </button>
                            </span>
                        )
                    })}
                    {hiddenCount > 0 && <span className="px-1 text-xs text-muted-foreground">+{hiddenCount}</span>}
                    {value.length === 0 && <span className="truncate text-muted-foreground">{placeholder}</span>}
                </div>
            </div>
            <PopoverContent
                align="start"
                sideOffset={8}
                className="w-(--anchor-width) max-w-(--available-width) gap-2 p-2"
            >
                <div className="flex items-center gap-1.5">
                    <div className="relative min-w-0 flex-1">
                        <IconSearch
                            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden="true"
                        />
                        <Input
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={t('content.editor.taxonomy.searchPlaceholder')}
                            aria-label={t('content.editor.taxonomy.searchPlaceholder')}
                            className="h-7 pl-7 text-xs"
                        />
                    </div>
                    {canCreate && !isAddOpen && (
                        <Button
                            type="button"
                            variant="outline"
                            size="icon-sm"
                            aria-label={t('content.editor.taxonomy.add')}
                            tooltip={t('content.editor.taxonomy.add')}
                            className="shrink-0"
                            onClick={handleStartAdd}
                        >
                            <IconPlus aria-hidden="true" />
                        </Button>
                    )}
                </div>
                {isAddOpen && <TermAddForm label={addLabel} t={t} onCreate={onCreate} onClose={handleCloseAdd} />}
                <TermOptionGrid
                    options={visibleOptions}
                    totalCount={options.length}
                    selectedSet={selectedSet}
                    emptyText={emptyText}
                    onToggle={handleToggle}
                    t={t}
                />
            </PopoverContent>
        </Popover>
    )
}
