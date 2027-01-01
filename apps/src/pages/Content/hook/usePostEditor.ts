/**
 * 内容编辑页数据组合器：按 publicId 读取详情，管理文档字段与保存流程，并暴露初始正文供块编辑器初始化。
 * 复用约定：详情读取与保存走 TanStack Query 与 contentAdminService，文档字段复用 ContentFormData 契约。
 * 关键约束：保留标识 create 表示新建态且不查详情；保存内容由调用方序列化正文后传入，校验失败时不发起请求。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { contentAdminService } from '@apps/services'
import { toastSuccess } from '@packages/components/Toast'
import type { AdminPostDetail, ContentUpsertInput, PostType } from '@packages/contracts'
import { POST_TYPE_LIST_PATH } from '@packages/register/post-types'
import { EMPTY_CONTENT_FORM, type ContentFormData } from '../Content.types'

export const CREATE_POST_PUBLIC_ID = 'create'

export interface UsePostEditorResult {
    isCreate: boolean
    formData: ContentFormData
    setFormData: Dispatch<SetStateAction<ContentFormData>>
    /** 已保存正文的 Markdown 原文，块编辑器挂载时一次性解析为块文档 */
    initialContent: string
    isLoading: boolean
    error: string | null
    actionError: string | null
    isPending: boolean
    /** 文档字段相对加载基线是否有改动，供顶栏状态与离开保护与正文脏状态合并 */
    isFormDirty: boolean
    handleSubmit: (content: string) => void
    handleCancel: () => void
}

const mapDetailToForm = (item: AdminPostDetail, postType: PostType): ContentFormData => ({
    id: item.id,
    postType,
    slug: item.slug,
    title: item.title,
    excerpt: item.excerpt,
    thumbnail: item.thumbnail,
    termIds: item.termIds,
})
const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

/** 分类/标签选择顺序不构成内容变更，按集合口径比较 */
const isSameIdSet = (left: readonly number[], right: readonly number[]): boolean =>
    left.length === right.length && left.every((id) => right.includes(id))

/** 字段级脏判定：任一保存字段与基线不同即视为有未保存修改 */
const isContentFormDirty = (current: ContentFormData, base: ContentFormData): boolean =>
    current.id !== base.id ||
    current.postType !== base.postType ||
    current.slug !== base.slug ||
    current.title !== base.title ||
    current.excerpt !== base.excerpt ||
    current.thumbnail !== base.thumbnail ||
    !isSameIdSet(current.termIds, base.termIds)

export const usePostEditor = (publicId: string): UsePostEditorResult => {
    const { t } = useTranslation()
    const navigate = useNavigate()
    const [searchParams] = useSearchParams()
    const queryClient = useQueryClient()
    const [draft, setDraft] = useState<ContentFormData | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    const isCreate = publicId === CREATE_POST_PUBLIC_ID
    const postType: PostType = searchParams.get('postType') ?? 'post'
    const listPath =
        postType === 'post' || postType === 'page'
            ? (POST_TYPE_LIST_PATH[postType] ?? '/posts')
            : `/type/${encodeURIComponent(postType)}`

    const detailQuery = useQuery({
        queryKey: ['content', 'admin', publicId, 'detail'],
        queryFn: ({ signal }) => contentAdminService.get(publicId, { signal }),
        enabled: !isCreate,
    })

    const detail = detailQuery.data?.item
    const baseForm = useMemo(
        () => (detail === undefined ? { ...EMPTY_CONTENT_FORM, postType } : mapDetailToForm(detail, postType)),
        [detail, postType],
    )
    const formData = draft ?? baseForm
    const setFormData: Dispatch<SetStateAction<ContentFormData>> = useCallback(
        (updater) => {
            setDraft((prev) => (typeof updater === 'function' ? updater(prev ?? baseForm) : updater))
        },
        [baseForm],
    )
    const isFormDirty = useMemo(() => isContentFormDirty(formData, baseForm), [formData, baseForm])

    const saveMutation = useMutation({
        mutationFn: (input: ContentUpsertInput) => contentAdminService.upsert(input),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['content'] })
            toastSuccess(t('content.toast.saveSuccess'))
            navigate(listPath)
        },
        onError: (error: unknown) => {
            setActionError(getErrorText(error, t('common.failed')))
        },
    })
    const { mutate } = saveMutation

    const handleSubmit = useCallback(
        (content: string): void => {
            setActionError(null)
            const { id, postType: formPostType, slug, title, excerpt, thumbnail, termIds } = formData
            if (title.trim() === '' || slug.trim() === '') {
                setActionError(t('content.error.titleAndSlugRequired'))
                return
            }
            if (!/^\d{1,80}$/.test(slug.trim())) {
                setActionError(t('content.error.slugDigitsOnly'))
                return
            }
            const input: ContentUpsertInput = {
                ...(id === null ? {} : { id }),
                postType: formPostType,
                slug: slug.trim(),
                title: title.trim(),
                content,
                excerpt,
                thumbnail,
                termIds,
                status: 'draft',
                visibility: 'public',
            }
            mutate(input)
        },
        [formData, mutate, t],
    )

    const handleCancel = useCallback((): void => {
        navigate(listPath)
    }, [navigate, listPath])

    return {
        isCreate,
        formData,
        setFormData,
        initialContent: detail === undefined ? '' : detail.content,
        isLoading: !isCreate && detailQuery.isLoading,
        error: detailQuery.error ? t('content.toast.detailFailed') : null,
        actionError,
        isPending: saveMutation.isPending,
        isFormDirty,
        handleSubmit,
        handleCancel,
    }
}
