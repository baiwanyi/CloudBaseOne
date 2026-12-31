/**
 * 块设置头部：展示当前顶层块的图标、名称与说明，供块属性面板顶部使用。
 * 复用约定：元信息来自 block-meta 的 BlockMeta，文案键经 EditorTranslate 翻译；
 * 本组件只负责展示，不包含可编辑字段或状态。
 * 关键约束：未知块类型由 readBlockMeta 的兜底元信息处理，本组件不判断块类型。
 */
'use client'

import type { BlockMeta } from '../block-meta'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface BlockSettingsHeaderProps {
    readonly meta: BlockMeta
    readonly t: EditorTranslate
}

export function BlockSettingsHeader({ meta, t }: BlockSettingsHeaderProps): ReactElement {
    const Icon = meta.icon
    return (
        <div className="flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
                <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{t(meta.labelKey)}</p>
                <p className="text-xs text-muted-foreground">{t(meta.descriptionKey)}</p>
            </div>
        </div>
    )
}
