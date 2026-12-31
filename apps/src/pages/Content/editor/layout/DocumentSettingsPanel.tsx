/**
 * 文档设置面板：编辑文章与页面级字段（别名、摘要、封面缩略图）并选择分类与标签。
 * 复用约定：字段值取自 usePostEditor 的 ContentFormData，分类/标签候选来自 useTermsQuery，封面选择复用 onRequestImage，修改经 onFormChange 回写。
 * 关键约束：标题由编辑器顶栏输入，本面板不重复提供；各字段分组使用可折叠面板且默认展开，别名与摘要同组；
 * 封面区域空态为 16:9 虚线选择卡、已选态为 16:9 预览卡（点击更换，右上角删除图标移除），移除后焦点回到选择卡；
 * 分类与标签复用 TermSelector（Popover 内搜索、添加与三列常用项按钮），空候选直接显示选择器，错误态提供重试；
 * 写回 termIds 时仅替换本组候选内的 id 并保留另一组已选 id，保存时整体替换关联；封面地址保存至 postmeta 的 thumbnail 键；候选读取失败保留已选值并展示错误。
 */
'use client'

import { IconChevronDown, IconPhoto, IconTrash } from '@tabler/icons-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { contentAdminService } from '@apps/services'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@components/ui/collapsible'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Textarea } from '@components/ui/textarea'
import { Button } from '@packages/components/Button'
import { PermissionCode, type TermItem } from '@packages/contracts'
import { TermSelector } from './TermSelector'
import type { ContentFormData, TermTaxonomy } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { ReactElement, ReactNode } from 'react'
import { useTermsQuery } from '../../hook/useTermsQuery'

/** 随机别名：13 位毫秒时间戳 + 3 位加密随机数（补零），纯数字且符合保存时的 1-80 位数字校验 */
function createRandomSlug(): string {
    const suffix = String(parseInt(crypto.randomUUID().slice(0, 4), 16) % 1000).padStart(3, '0')
    return `${Date.now()}${suffix}`
}

export interface DocumentSettingsPanelProps {
    formData: ContentFormData
    onFormChange: (updater: (prev: ContentFormData) => ContentFormData) => void
    onRequestImage: () => Promise<string | null>
    t: EditorTranslate
}

interface SettingsSectionProps {
    readonly title: string
    readonly children: ReactNode
}

function SettingsSection({ title, children }: SettingsSectionProps): ReactElement {
    return (
        <Collapsible defaultOpen className="flex flex-col gap-2">
            <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-1 text-left text-xs font-medium text-muted-foreground">
                <span className="flex-1">{title}</span>
                <IconChevronDown
                    className="size-3.5 transition-transform group-aria-expanded:rotate-180"
                    aria-hidden="true"
                />
            </CollapsibleTrigger>
            <CollapsibleContent className="h-(--collapsible-panel-height) min-w-0 overflow-hidden transition-[height] duration-200 data-ending-style:h-0 data-starting-style:h-0">
                <div className="flex flex-col gap-3 pt-0.5">{children}</div>
            </CollapsibleContent>
        </Collapsible>
    )
}

interface CoverImageFieldProps {
    readonly value: string
    readonly onChange: (value: string) => void
    readonly onRequestImage: () => Promise<string | null>
    readonly t: EditorTranslate
}

function CoverImageField({ value, onChange, onRequestImage, t }: CoverImageFieldProps): ReactElement {
    const hintId = useId()
    const selectButtonRef = useRef<HTMLButtonElement>(null)
    const shouldFocusSelectRef = useRef(false)
    const [isPicking, setIsPicking] = useState(false)
    const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
    const isImageBroken = brokenUrl === value

    useEffect(() => {
        if (value !== '' || !shouldFocusSelectRef.current) return
        shouldFocusSelectRef.current = false
        selectButtonRef.current?.focus()
    }, [value])

    const handlePick = async (): Promise<void> => {
        if (isPicking) return
        setIsPicking(true)
        try {
            const url = await onRequestImage()
            if (url !== null) onChange(url)
        } finally {
            setIsPicking(false)
        }
    }

    const handleRemove = (): void => {
        shouldFocusSelectRef.current = true
        onChange('')
    }

    if (value === '') {
        return (
            <button
                ref={selectButtonRef}
                type="button"
                disabled={isPicking}
                aria-label={t('content.editor.thumbnail.select')}
                aria-describedby={hintId}
                className="flex aspect-video w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-secondary/40 px-4 text-center transition-colors outline-none hover:border-ring hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                <IconPhoto className="size-6 text-muted-foreground" aria-hidden="true" />
                <span className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-xs">
                    {isPicking ? t('content.editor.thumbnail.picking') : t('content.editor.thumbnail.select')}
                </span>
                <span id={hintId} className="text-xs text-muted-foreground">
                    {t('content.editor.thumbnail.hint')}
                </span>
            </button>
        )
    }

    return (
        <div className="relative overflow-hidden rounded-lg border border-border bg-secondary focus-within:ring-3 focus-within:ring-ring/50">
            <button
                type="button"
                disabled={isPicking}
                aria-label={t('content.editor.thumbnail.change')}
                className="flex aspect-video w-full cursor-pointer items-center justify-center outline-none disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                {isImageBroken ? (
                    <IconPhoto className="size-6 text-muted-foreground" aria-hidden="true" />
                ) : (
                    <img
                        src={value}
                        alt=""
                        className="size-full object-cover"
                        loading="lazy"
                        onError={() => setBrokenUrl(value)}
                    />
                )}
            </button>
            <Button
                variant="destructive"
                size="icon"
                aria-label={t('content.editor.thumbnail.remove')}
                className="absolute right-2 top-2 opacity-50"
                disabled={isPicking}
                onClick={handleRemove}
            >
                <IconTrash className="size-4" aria-hidden="true" />
            </Button>
        </div>
    )
}

interface TermGroupProps {
    readonly taxonomy: TermTaxonomy
    readonly label: string
    readonly items: readonly TermItem[]
    readonly isLoading: boolean
    readonly error: string | null
    readonly selectedIds: readonly number[]
    readonly placeholder: string
    readonly canCreate: boolean
    readonly onChange: (values: string[]) => void
    readonly onRetry: () => void
    readonly t: EditorTranslate
}

function TermGroup({
    taxonomy,
    label,
    items,
    isLoading,
    error,
    selectedIds,
    placeholder,
    canCreate,
    onChange,
    onRetry,
    t,
}: TermGroupProps): ReactElement {
    const queryClient = useQueryClient()
    const options = useMemo(
        () =>
            [...items]
                .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
                .map((item) => ({ value: String(item.id), label: item.name })),
        [items],
    )
    const createMutation = useMutation({
        mutationFn: async (name: string): Promise<{ id: number }> => {
            const result = await contentAdminService.termUpsert({
                taxonomy,
                name,
                slug: `${taxonomy}-${Date.now()}`,
            })
            await queryClient.invalidateQueries({ queryKey: ['content', 'terms', taxonomy, 'list'] })
            return result
        },
        onSuccess: (result): void => {
            onChange([...selectedIds.map(String), String(result.id)])
        },
    })

    const handleCreate = async (name: string): Promise<void> => {
        await createMutation.mutateAsync(name)
    }

    if (isLoading) {
        return <Skeleton className="h-8 w-full" />
    }
    if (error !== null) {
        return (
            <div className="flex items-center gap-2 rounded-lg border border-border bg-secondary/30 px-3 py-2">
                <p className="min-w-0 flex-1 text-xs text-destructive">{error}</p>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-xs"
                    onClick={onRetry}
                >
                    {t('content.editor.taxonomy.retry')}
                </Button>
            </div>
        )
    }
    return (
        <TermSelector
            label={label}
            value={selectedIds.map(String)}
            options={options}
            placeholder={placeholder}
            emptyText={t('content.editor.taxonomy.emptyOptions')}
            addLabel={t(
                taxonomy === 'category'
                    ? 'content.editor.taxonomy.createLabel.category'
                    : 'content.editor.taxonomy.createLabel.tag',
            )}
            canCreate={canCreate}
            onChange={onChange}
            onCreate={handleCreate}
            t={t}
        />
    )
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
    const canCreate = useMemo(() => getPermissionKeys().includes(PermissionCode.CONTENT_UPDATE), [])

    const handleCategoriesChange = (next: string[]): void => {
        const nextIds = next.map(Number).filter((id) => Number.isFinite(id))
        onFormChange((prev) => ({
            ...prev,
            termIds: [...prev.termIds.filter((id) => !categoryIdSet.has(id)), ...nextIds],
        }))
    }

    const handleTagsChange = (next: string[]): void => {
        const nextIds = next.map(Number).filter((id) => Number.isFinite(id))
        onFormChange((prev) => ({
            ...prev,
            termIds: [...prev.termIds.filter((id) => !tagIdSet.has(id)), ...nextIds],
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
