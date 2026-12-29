/**
 * 块插入菜单：提供搜索、分组列表与键盘选择的浮动面板，定位在触发按钮附近。
 * 复用约定：分组与文案键取自 block-meta，插入动作由调用方执行，本组件只负责选择与关闭。
 * 关键约束：点击面板外部或按 Esc 关闭；窄屏改为底部弹出；搜索仅按名称过滤。
 */
'use client'

import { IconSearch } from '@tabler/icons-react'
import { cn } from 'cn'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { InsertableBlockType } from '../model/types'
import type { EditorTranslate } from '../translate'
import type { CSSProperties, KeyboardEvent, ReactElement } from 'react'
import { BLOCK_META, INSERT_GROUPS } from '../block-meta'

type InserterStyle = CSSProperties & Record<'--inserter-x' | '--inserter-y', string>

export interface BlockInserterProps {
    anchor: { readonly left: number; readonly top: number }
    onClose: () => void
    onInsert: (type: InsertableBlockType) => void
    t: EditorTranslate
}

export function BlockInserter({ anchor, onClose, onInsert, t }: BlockInserterProps): ReactElement {
    const [keyword, setKeyword] = useState('')
    const [activeIndex, setActiveIndex] = useState(0)
    const rootRef = useRef<HTMLDivElement | null>(null)
    const inputRef = useRef<HTMLInputElement | null>(null)

    const groups = useMemo(() => {
        const normalized = keyword.trim().toLowerCase()
        return INSERT_GROUPS.map((group) => ({
            labelKey: group.labelKey,
            types: group.types.filter((type) => {
                if (normalized.length === 0) return true
                const label = t(BLOCK_META[type].labelKey).toLowerCase()
                return label.includes(normalized)
            }),
        })).filter((group) => group.types.length > 0)
    }, [keyword, t])

    const flatTypes = groups.flatMap((group) => group.types)

    useEffect(() => {
        inputRef.current?.focus()
    }, [])

    useEffect(() => {
        const handlePointerDown = (event: PointerEvent): void => {
            if (rootRef.current === null) return
            if (event.target instanceof Node && rootRef.current.contains(event.target)) return
            onClose()
        }
        document.addEventListener('pointerdown', handlePointerDown)
        return (): void => document.removeEventListener('pointerdown', handlePointerDown)
    }, [onClose])

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
            return
        }
        if (event.key === 'ArrowDown') {
            event.preventDefault()
            if (flatTypes.length > 0) setActiveIndex((prev) => (prev + 1) % flatTypes.length)
            return
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault()
            if (flatTypes.length > 0) setActiveIndex((prev) => (prev - 1 + flatTypes.length) % flatTypes.length)
            return
        }
        if (event.key === 'Enter') {
            event.preventDefault()
            const type = flatTypes[activeIndex]
            if (type === undefined) return
            onInsert(type)
            onClose()
        }
    }

    const style: InserterStyle = {
        '--inserter-x': `${anchor.left}px`,
        '--inserter-y': `${anchor.top}px`,
    }

    return (
        <div
            ref={rootRef}
            role="dialog"
            aria-label={t('content.editor.inserter.title')}
            style={style}
            onKeyDown={handleKeyDown}
            className="fixed z-50 flex max-h-[56vh] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl max-lg:inset-x-4 max-lg:bottom-4 lg:top-(--inserter-y) lg:left-(--inserter-x) lg:max-h-110 lg:w-80"
        >
            <div className="flex items-center gap-2 border-b border-border px-3 py-2.5 text-muted-foreground">
                <IconSearch className="size-4" aria-hidden="true" />
                <input
                    ref={inputRef}
                    value={keyword}
                    onChange={(event) => {
                        setKeyword(event.target.value)
                        setActiveIndex(0)
                    }}
                    placeholder={t('content.editor.inserter.search')}
                    aria-label={t('content.editor.inserter.search')}
                    className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
                />
            </div>
            <div className="overflow-y-auto p-1.5">
                {groups.length === 0 ? (
                    <p className="px-2 py-6 text-center text-xs text-muted-foreground">
                        {t('content.editor.inserter.empty')}
                    </p>
                ) : (
                    groups.map((group) => (
                        <div key={group.labelKey}>
                            <div className="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted-foreground">
                                {t(group.labelKey)}
                            </div>
                            {group.types.map((type) => {
                                const meta = BLOCK_META[type]
                                const Icon = meta.icon
                                const isActive = flatTypes[activeIndex] === type
                                return (
                                    <button
                                        key={type}
                                        type="button"
                                        className={cn(
                                            'flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm text-foreground',
                                            isActive && 'bg-accent',
                                        )}
                                        onMouseEnter={() => setActiveIndex(flatTypes.indexOf(type))}
                                        onClick={() => {
                                            onInsert(type)
                                            onClose()
                                        }}
                                    >
                                        <span className="flex size-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground">
                                            <Icon className="size-4" aria-hidden="true" />
                                        </span>
                                        <span>{t(meta.labelKey)}</span>
                                        <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">
                                            {t(meta.descriptionKey)}
                                        </span>
                                    </button>
                                )
                            })}
                        </div>
                    ))
                )}
            </div>
        </div>
    )
}
