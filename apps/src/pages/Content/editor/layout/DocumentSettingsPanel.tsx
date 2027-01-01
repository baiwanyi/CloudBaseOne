/**
 * 文档设置面板：编辑文章与页面级字段（别名、摘要、封面缩略图）并选择分类与标签。
 * 复用约定：字段值取自 usePostEditor 的 ContentFormData，分类/标签候选来自 useTermsQuery，封面选择复用 onRequestImage，修改经 onFormChange 回写；
 * 折叠分组、封面字段与分类标签分组分别由 SettingsSection / CoverImageField / TermGroup 提供。
 * 关键约束：标题由编辑器顶栏输入，本面板不重复提供；写回 termIds 时仅替换本组候选内的 id 并保留另一组已选 id，保存时整体替换关联；
 * 封面地址保存至 postmeta 的 thumbnail 键；候选读取失败保留已选值并展示错误。
 */
'use client'

import { useMemo } from 'react'
import { CoverImageField } from '@apps/blocks/CoverImageField'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { useThumbnailSizes } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Textarea } from '@components/ui/textarea'
import { Button } from '@packages/components/Button'
import { PermissionCode } from '@packages/contracts'
import { SettingsSection } from './SettingsSection'
import { TermGroup } from './TermGroup'
import type { ContentFormData } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'
import { useTermsQuery } from '../../hook/useTermsQuery'

/** 随机别名：13 位毫秒时间戳 + 3 位加密随机数（补零），纯数字且符合保存时的 1-80 位数字校验 */
function createRandomSlug(): string {
    const suffix = String(parseInt(crypto.randomUUID().slice(0, 4), 16) % 1000).padStart(3, '0')
    return `${Date.now()}${suffix}`
}

/** 合并某一组候选内的已选 id：仅替换本组候选范围内的项，保留另一组已选 */
function mergeGroupTermIds(
    prevIds: readonly number[],
    groupIds: ReadonlySet<number>,
    nextValues: readonly string[],
): number[] {
    const nextIds = nextValues.map(Number).filter((id) => Number.isFinite(id))
    return [...prevIds.filter((id) => !groupIds.has(id)), ...nextIds]
}

export interface DocumentSettingsPanelProps {
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

export function DocumentSettingsPanel({
    formData,
    onFormChange,
    onRequestImage,
    t,
}: DocumentSettingsPanelProps): ReactElement {
    const categories = useTermsQuery('category')
    const tags = useTermsQuery('tag')
    const categoryIdSet = useMemo(() => new Set(categories.items.map((item) => item.id)), [categories.items])
    const tagIdSet = useMemo(() => new Set(tags.items.map((item) => item.id)), [tags.items])
    const canCreate = getPermissionKeys().includes(PermissionCode.CONTENT_UPDATE)
    const thumbnailSizes = useThumbnailSizes()
    const thumbnailSize = formData.postType === 'page' ? thumbnailSizes.page : thumbnailSizes.post

    const handleCategoriesChange = (next: string[]): void => {
        onFormChange((prev) => ({
            ...prev,
            termIds: mergeGroupTermIds(prev.termIds, categoryIdSet, next),
        }))
    }

    const handleTagsChange = (next: string[]): void => {
        onFormChange((prev) => ({
            ...prev,
            termIds: mergeGroupTermIds(prev.termIds, tagIdSet, next),
        }))
    }

    const handleRandomSlug = (): void => {
        onFormChange((prev) => ({ ...prev, slug: createRandomSlug() }))
    }

    const handleThumbnailChange = (thumbnail: string): void => {
        onFormChange((prev) => ({ ...prev, thumbnail }))
    }

    return (
        <div className="flex flex-col gap-4 p-4">
            <SettingsSection title={t('content.editor.section.basic')}>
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
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="mr-1 h-7 shrink-0 px-2 text-xs text-muted-foreground"
                            onClick={handleRandomSlug}
                        >
                            {t('content.editor.slug.random')}
                        </Button>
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
            </SettingsSection>
            <SettingsSection title={t('content.editor.field.thumbnail')}>
                <CoverImageField
                    value={formData.thumbnail}
                    onChange={handleThumbnailChange}
                    onRequestImage={onRequestImage}
                    size={thumbnailSize}
                    t={t}
                />
            </SettingsSection>
            <SettingsSection title={t('content.editor.field.categories')}>
                <TermGroup
                    taxonomy="category"
                    label={t('content.editor.field.categories')}
                    items={categories.items}
                    isLoading={categories.isLoading}
                    error={categories.error}
                    selectedIds={formData.termIds.filter((id) => categoryIdSet.has(id))}
                    placeholder={t('content.editor.categories.placeholder')}
                    canCreate={canCreate}
                    onChange={handleCategoriesChange}
                    onRetry={categories.refetch}
                    t={t}
                />
            </SettingsSection>
            <SettingsSection title={t('content.editor.field.tags')}>
                <TermGroup
                    taxonomy="tag"
                    label={t('content.editor.field.tags')}
                    items={tags.items}
                    isLoading={tags.isLoading}
                    error={tags.error}
                    selectedIds={formData.termIds.filter((id) => tagIdSet.has(id))}
                    placeholder={t('content.editor.tags.placeholder')}
                    canCreate={canCreate}
                    onChange={handleTagsChange}
                    onRetry={tags.refetch}
                    t={t}
                />
            </SettingsSection>
        </div>
    )
}
