/**
 * 分类/标签分组字段：串联候选查询状态、新建 mutation 与 TermSelector 选择器。
 * 复用约定：候选来自调用方查询结果，新建走 contentAdminService.termUpsert 并刷新对应 terms 列表；
 * 加载态用 Skeleton，错误态展示文案与重试按钮，其余情况交给 TermSelector。
 * 关键约束：新建成功合并新 id 时必须读取最新已选，避免创建期间的用户选择被旧闭包覆盖；
 * onChange 接收完整字符串值数组，由调用方按组回写到表单。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'
import { contentAdminService } from '@apps/services'
import { Skeleton } from '@components/ui/skeleton'
import { Button } from '@packages/components/Button'
import type { TermItem } from '@packages/contracts'
import { TermSelector } from './TermSelector'
import type { TermTaxonomy } from '../../Content.types'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'
import { useLatestRef } from '../hook/useLatestRef'

export interface TermGroupProps {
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

export function TermGroup({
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
    const selectedIdsRef = useLatestRef(selectedIds)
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
            // 创建期间用户可能继续切换选项，用最新已选合并新 id，避免旧闭包覆盖
            onChange([...selectedIdsRef.current.map(String), String(result.id)])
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
