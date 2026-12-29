/**
 * 文档设置面板：编辑文章级字段（标题、标识、摘要）并选择分类与标签。
 * 复用约定：字段值取自 usePostEditor 的 ContentFormData，分类/标签候选来自 useTermsQuery，修改经 onFormChange 回写。
 * 关键约束：分类与标签均为多选并以 term_taxonomy id 写入 termIds，保存时整体替换关联；候选读取失败保留已选值并展示错误。
 */
'use client'

import { cn } from 'cn'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import type { TermItem } from '@packages/contracts'
import type { ContentFormData } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'
import { useTermsQuery } from '../../hook/useTermsQuery'

const CHIP_CLASS = 'h-7 rounded-full border px-2.5 text-xs font-medium transition-colors'
const CHIP_SELECTED_CLASS = 'border-primary bg-primary text-primary-foreground'
const CHIP_IDLE_CLASS = 'border-border bg-secondary text-secondary-foreground hover:bg-accent'

export interface DocumentSettingsPanelProps {
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    t: EditorTranslate
}

interface TermGroupProps {
    readonly label: string
    readonly items: readonly TermItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly selectedIds: readonly number[]
    readonly onToggle: (id: number) => void
    readonly t: EditorTranslate
}

function TermGroup({
    label,
    items,
    isLoading,
    error,
    selectedIds,
    onToggle,
    t,
}: TermGroupProps): ReactElement {
    return (
        <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-muted-foreground">{label}</span>
            {isLoading ? (
                <p className="text-xs text-muted-foreground">{t('common.loading')}</p>
            ) : error !== null ? (
                <p className="text-xs text-destructive">{error}</p>
            ) : items.length === 0 ? (
                <p className="text-xs text-muted-foreground">{t('content.editor.taxonomyEmpty')}</p>
            ) : (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
                    {items.map((item) => {
                        const isSelected = selectedIds.includes(item.id)
                        return (
                            <button
                                key={item.id}
                                type="button"
                                aria-pressed={isSelected}
                                className={cn(CHIP_CLASS, isSelected ? CHIP_SELECTED_CLASS : CHIP_IDLE_CLASS)}
                                onClick={() => onToggle(item.id)}
                            >
                                {item.name}
                            </button>
                        )
                    })}
                </div>
            )}
        </div>
    )
}

export function DocumentSettingsPanel({
    formData,
    onFormChange,
    t,
}: DocumentSettingsPanelProps): ReactElement {
    const categories = useTermsQuery('category')
    const tags = useTermsQuery('tag')

    const handleToggleTerm = (id: number): void => {
        onFormChange((prev) => ({
            ...prev,
            termIds: prev.termIds.includes(id)
                ? prev.termIds.filter((termId) => termId !== id)
                : [...prev.termIds, id],
        }))
    }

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
            <TermGroup
                label={t('content.editor.field.categories')}
                items={categories.items}
                isLoading={categories.isLoading}
                error={categories.error}
                selectedIds={formData.termIds}
                onToggle={handleToggleTerm}
                t={t}
            />
            <TermGroup
                label={t('content.editor.field.tags')}
                items={tags.items}
                isLoading={tags.isLoading}
                error={tags.error}
                selectedIds={formData.termIds}
                onToggle={handleToggleTerm}
                t={t}
            />
        </div>
    )
}
