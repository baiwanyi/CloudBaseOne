/**
 * 标题导航：复刻原 Markdown 编辑器的右侧标题导航，常驻细线列悬停展开目录，点击跳转到对应标题块。
 * 复用约定：大纲数据来自 model/outline，只收录二至四级非空标题；目录条目复用 shadcn Button。
 * 关键约束：展开收起交给 group-hover 不维护开合状态；面板右对齐自右向左展开；无标题时不渲染。
 */
'use client'

import { cn } from 'cn'
import { Button } from '@packages/components/Button'
import type { OutlineItem } from '../model/outline'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

/** 细线列可见容量：按 70vh / 每条 8px 估算，超出部分由容器裁剪，不必渲染 */
const VISIBLE_BAR_COUNT = 120

/** 细线宽度按标题层级递减：2 级 26px、3 级 18px、4 级 10px（与原编辑器一致） */
const BAR_WIDTH_CLASS: Readonly<Record<number, string>> = {
    2: 'w-[26px]',
    3: 'w-[18px]',
    4: 'w-[10px]',
}

/** 目录条目缩进按层级递增：2 级 20px、3 级 32px、4 级 44px（与原编辑器一致） */
const INDENT_CLASS: Readonly<Record<number, string>> = {
    2: 'pl-5',
    3: 'pl-8',
    4: 'pl-11',
}

export interface HeadingNavProps {
    readonly items: readonly OutlineItem[]
    readonly onSelect: (item: OutlineItem) => void
    readonly t: EditorTranslate
}

export function HeadingNav({ items, onSelect, t }: HeadingNavProps): ReactElement | null {
    if (items.length === 0) return null
    const barItems = items.slice(0, VISIBLE_BAR_COUNT)

    return (
        <nav aria-label={t('content.editor.outline')} className="group/headingnav relative">
            <div aria-hidden="true" className="flex max-h-[70vh] flex-col items-end overflow-hidden py-2">
                {barItems.map((item) => (
                    <span key={item.blockId} className="flex h-2 shrink-0 items-center justify-end">
                        <span
                            className={cn(
                                'h-0.5 rounded-full bg-muted-foreground/40 transition-colors group-hover/headingnav:bg-muted-foreground/70',
                                BAR_WIDTH_CLASS[item.level] ?? 'w-[10px]',
                            )}
                        />
                    </span>
                ))}
            </div>
            <div className="invisible absolute top-0 right-0 max-h-[70vh] w-56 translate-x-3 overflow-auto rounded-xl bg-popover p-2 opacity-0 shadow-xl transition-[opacity,translate,visibility] duration-200 ease-out group-hover/headingnav:visible group-hover/headingnav:translate-x-0 group-hover/headingnav:opacity-100">
                {items.map((item) => (
                    <Button
                        key={item.blockId}
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={cn('w-full justify-start', INDENT_CLASS[item.level] ?? 'pl-5')}
                        onClick={() => onSelect(item)}
                    >
                        <span className="truncate">{item.text}</span>
                    </Button>
                ))}
            </div>
        </nav>
    )
}
