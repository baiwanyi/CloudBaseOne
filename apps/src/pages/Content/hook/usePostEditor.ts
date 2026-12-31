/**
 * 内容编辑页数据组合器：按 publicId 读取详情，管理文档字段与保存流程，并暴露初始正文供块编辑器初始化。
 * 复用约定：详情读取与保存走 TanStack Query 与 contentAdminService，文档字段复用 ContentFormData 契约。
 * 关键约束：保留标识 create 表示新建态且不查详情；保存内容由调用方序列化正文后传入，校验失败时不发起请求。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState, type Dispatch, type SetStateAction } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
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
const getErrorText = (error: unknown): string => (error instanceof Error ? error.message : '操作失败')

export const usePostEditor = (publicId: string): UsePostEditorResult => {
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
    const baseForm = detail === undefined ? { ...EMPTY_CONTENT_FORM, postType } : mapDetailToForm(detail, postType)
    const formData = draft ?? baseForm
    const setFormData: Dispatch<SetStateAction<ContentFormData>> = (updater) => {
        setDraft((prev) => (typeof updater === 'function' ? updater(prev ?? baseForm) : updater))
    }

    const saveMutation = useMutation({
        mutationFn: (input: ContentUpsertInput) => contentAdminService.upsert(input),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['content'] })
            toastSuccess('保存成功')
            navigate(listPath)
        },
        onError: (error: unknown) => {
            setActionError(getErrorText(error))
        },
    })

    const handleSubmit = (content: string): void => {
        setActionError(null)
        const { id, postType: formPostType, slug, title, excerpt, thumbnail, termIds } = formData
        if (title.trim() === '' || slug.trim() === '') {
            setActionError('请填写标题与别名')
            return
        }
        if (!/^\d{1,80}$/.test(slug.trim())) {
            setActionError('别名必须为 1-80 位纯数字')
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
        saveMutation.mutate(input)
    }

    const handleCancel = useCallback((): void => {
        navigate(listPath)
    }, [navigate, listPath])

    return {
        isCreate,
        formData,
        setFormData,
        initialContent: detail === undefined ? '' : detail.content,
        isLoading: !isCreate && detailQuery.isLoading,
        error: detailQuery.error ? '获取内容详情失败' : null,
        actionError,
        isPending: saveMutation.isPending,
        handleSubmit,
        handleCancel,
    }
}
