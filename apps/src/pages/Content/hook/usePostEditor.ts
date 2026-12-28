/**
 * 内容编辑页组合器：按 publicId 读取详情并管理表单与保存流程。
 * 复用约定：详情读取走 TanStack Query（键 ['content', 'admin', publicId, 'detail']），写入经 contentAdminService。
 * 关键约束：保留标识 create 表示新建态且不查详情；提交前校验标题与标识，错误经 toast 与页面错误展示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState, type Dispatch, type SetStateAction, type SubmitEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { contentAdminService } from '@apps/services'
import type { AdminPostDetail, ContentUpsertInput, PostType } from '@packages/contracts'
import { POST_TYPE_LIST_PATH } from '@packages/register/post-types'
import { EMPTY_CONTENT_FORM, type ContentFormData } from '../Content.types'

export const CREATE_POST_PUBLIC_ID = 'create'

export interface UsePostEditorResult {
    isCreate: boolean
    formData: ContentFormData
    setFormData: Dispatch<SetStateAction<ContentFormData>>
    isLoading: boolean
    error: string | null
    actionError: string | null
    isPending: boolean
    handleSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    handleCancel: () => void
}

const mapDetailToForm = (item: AdminPostDetail, postType: PostType): ContentFormData => ({
    id: item.id,
    postType,
    slug: item.slug,
    title: item.title,
    content: item.content,
    excerpt: item.excerpt,
})
const getErrorText = (error: unknown): string => error instanceof Error ? error.message : '操作失败'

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
            ? (POST_TYPE_LIST_PATH[postType] ?? '/content/posts')
            : `/content/type/${encodeURIComponent(postType)}`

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
            toast.success('保存成功')
            navigate(listPath)
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toast.error(message)
        },
    })

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        setActionError(null)
        const { id, postType, slug, title, content, excerpt } = formData
        if (title.trim() === '' || slug.trim() === '') {
            const message = '请填写标题与标识'
            setActionError(message)
            toast.error(message)
            return
        }
        const input: ContentUpsertInput = {
            ...(id === null ? {} : { id }),
            postType,
            slug: slug.trim(),
            title: title.trim(),
            content,
            excerpt,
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
        isLoading: !isCreate && detailQuery.isLoading,
        error: detailQuery.error ? '获取内容详情失败' : null,
        actionError,
        isPending: saveMutation.isPending,
        handleSubmit,
        handleCancel,
    }
}
