/**
 * 文档设置面板：编辑文章级字段（标题、标识、摘要）。
 * 复用约定：字段值取自 usePostEditor 的 ContentFormData，经 onFormChange 回写页面状态。
 * 关键约束：字段口径与保存校验一致；内容类型与发布状态保持现状，不在本面板修改。
 */
'use client'

import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { ContentFormData } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface DocumentSettingsPanelProps {
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    t: EditorTranslate
}

export function DocumentSettingsPanel({
    formData,
    onFormChange,
    t,
}: DocumentSettingsPanelProps): ReactElement {
    return (
        <div className="flex flex-col gap-4 p-4">
            <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="doc-title">
                    {t('content.label.title')}
                </label>
                <Input
                    id="doc-title"
                    value={formData.title}
                    onChange={(event) => onFormChange((prev) => ({ ...prev, title: event.target.value }))}
                />
            </div>
            <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="doc-slug">
                    {t('content.editor.field.slug')}
                </label>
                <div className="flex items-center rounded-lg border border-input pl-2.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
                    <span className="text-sm text-muted-foreground" aria-hidden="true">
                        /
                    </span>
                    <Input
                        id="doc-slug"
                        value={formData.slug}
                        onChange={(event) => onFormChange((prev) => ({ ...prev, slug: event.target.value }))}
                        className="border-0 shadow-none focus-visible:border-0 focus-visible:ring-0 dark:bg-transparent"
                        spellCheck={false}
                    />
                </div>
            </div>
            <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="doc-excerpt">
                    {t('content.label.excerpt')}
                </label>
                <Textarea
                    id="doc-excerpt"
                    rows={4}
                    value={formData.excerpt}
                    onChange={(event) => onFormChange((prev) => ({ ...prev, excerpt: event.target.value }))}
                />
            </div>
        </div>
    )
}
