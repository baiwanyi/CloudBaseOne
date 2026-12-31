/**
 * 块设置面板：按编辑器当前顶层块类型渲染可编辑属性（标题层级、列表顺序、代码语言、图片地址与替代文本）。
 * 复用约定：属性读取来自 mdeditor 的 activeBlock 事件，写入统一经 onApplyBlockAttrs 生成属性补丁；
 * 块类型展示信息取自 block-meta，头部与字段分别委托 BlockSettingsHeader 与 BlockPropsFields。
 * 关键约束：只暴露 Markdown 可表达的属性，字段与当前块类型不匹配时编辑器会忽略；
 * 无当前块时展示空态占位，不渲染字段区域。
 */
'use client'

import { BlockPropsFields } from './BlockPropsFields'
import { BlockSettingsHeader } from './BlockSettingsHeader'
import type { EditorTranslate } from '../translate'
import type { EditorActiveBlock, EditorBlockAttrsPatch } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'
import { readBlockMeta } from '../block-meta'

export interface BlockSettingsPanelProps {
    block: EditorActiveBlock | null
    onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

export function BlockSettingsPanel({
    block,
    onApplyBlockAttrs,
    onRequestImage,
    t,
}: BlockSettingsPanelProps): ReactElement {
    if (block === null) {
        return <p className="px-4 py-4 text-sm text-muted-foreground">{t('content.editor.panel.blockEmpty')}</p>
    }

    return (
        <div className="flex flex-col gap-5 p-4">
            <BlockSettingsHeader meta={readBlockMeta(block.type)} t={t} />
            <BlockPropsFields
                block={block}
                onApplyBlockAttrs={onApplyBlockAttrs}
                onRequestImage={onRequestImage}
                t={t}
            />
        </div>
    )
}
