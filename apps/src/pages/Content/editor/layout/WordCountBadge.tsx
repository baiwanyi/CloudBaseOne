/**
 * 字数显示：实时显示块文档的去空白字符数，口径与原 Markdown 编辑器一致。
 * 复用约定：统计复用 model/word-count，300ms 防抖合并连续输入；视觉沿用原编辑器右下角数字样式。
 * 关键约束：只显示数字不带单位（千分位格式），空文档 0 字时不渲染；绝对定位在父级画布容器右下角。
 */
'use client'

import { useEffect, useState } from 'react'
import type { BlockDocument } from '../model/types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'
import { countDocumentChars } from '../model/word-count'

/** 统计防抖：输入停顿后再遍历块模型，连续输入时不做无谓计算 */
const COUNT_DEBOUNCE_MS = 300

export interface WordCountBadgeProps {
    readonly doc: BlockDocument
    readonly t: EditorTranslate
}

export function WordCountBadge({ doc, t }: WordCountBadgeProps): ReactElement | null {
    const [count, setCount] = useState<number>(() => countDocumentChars(doc))

    useEffect(() => {
        const timer = setTimeout(() => {
            setCount(countDocumentChars(doc))
        }, COUNT_DEBOUNCE_MS)
        return (): void => clearTimeout(timer)
    }, [doc])

    if (count === 0) return null

    const formatted = count.toLocaleString('zh-CN')
    return (
        <span
            className="pointer-events-none absolute right-4 bottom-4 text-xl font-light italic tabular-nums opacity-80"
            title={t('content.editor.wordCount')}
            aria-label={t('content.editor.wordCountAria', { count: formatted })}
        >
            {formatted}
        </span>
    )
}
