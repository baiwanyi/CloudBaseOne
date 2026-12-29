/**
 * 登录轮播写操作 Hook：维护展示元数据、启停状态、排序与删除。
 * 复用约定：文章正文与分类由文章编辑器维护；本 Hook 仅调用内容服务的 carousel 端点与现有发布/删除端点。
 * 关键约束：提交前用 zod 校验图片与链接协议；排序按当前分类完整 ID 序列一次提交；失败保留中文原文。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState, type SubmitEvent } from 'react'
import { z } from 'zod'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { contentAdminService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { AdminCarouselItem } from '@packages/contracts'
import { EMPTY_LOGIN_CAROUSEL_FORM, mapCarouselToForm, type LoginCarouselFormData, type UseLoginCarouselMutationsResult } from '../LoginCarousel.types'

const HTTP_URL_PATTERN = /^https?:\/\/\S+$/u
const LINK_URL_PATTERN = /^(?:https?:\/\/\S+|\/[^/]\S*)$/u

const formSchema = z.object({
    imageUrl: z.string().trim().min(1, '请上传轮播图片').regex(HTTP_URL_PATTERN, '图片地址必须为 http/https'),
    imageFileId: z.number().int().positive().nullable(),
    linkUrl: z.string().trim().refine(
        (value) => value === '' || LINK_URL_PATTERN.test(value),
        '跳转链接仅支持站内路径或 http/https',
    ),
    linkLabel: z.string().trim().max(64),
    badge: z.string().trim().max(64),
    emphasisText: z.string().trim().max(128),
    authorName: z.string().trim().max(128),
    authorAvatarUrl: z.string().trim().refine(
        (value) => value === '' || HTTP_URL_PATTERN.test(value),
        '作者头像地址必须为 http/https',
    ),
    sortOrder: z.number().int(),
})

const getErrorText = (error: unknown): string => error instanceof Error ? error.message : '操作失败'

export const useLoginCarouselMutations = (items: readonly AdminCarouselItem[]): UseLoginCarouselMutationsResult => {
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const [deleteTarget, setDeleteTarget] = useState<AdminCarouselItem | null>(null)
    const { isOpen, editingItem, formData, setFormData, openEdit, close } =
        useFormDialog<AdminCarouselItem, LoginCarouselFormData>(EMPTY_LOGIN_CAROUSEL_FORM, mapCarouselToForm)

    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['content'] })
    }

    const metaMutation = useMutation({
        mutationFn: (data: LoginCarouselFormData) => {
            if (editingItem === null) return Promise.reject(new Error('未选择轮播项'))
            return contentAdminService.carouselMeta({ postId: editingItem.id, ...data })
        },
        onSuccess: async () => {
            await invalidate()
            close()
            setActionError(null)
            toastSuccess('轮播设置已保存')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toastFailure(message)
        },
    })

    const publishMutation = useMutation({
        mutationFn: ({ id, status }: { id: number; status: 'draft' | 'published' }) =>
            contentAdminService.publish(id, status),
        onSuccess: async () => {
            await invalidate()
            toastSuccess('状态已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toastFailure(message)
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => contentAdminService.remove(id),
        onSuccess: async () => {
            await invalidate()
            setDeleteTarget(null)
            setActionError(null)
            toastSuccess('删除成功')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toastFailure(message)
        },
    })

    const reorderMutation = useMutation({
        mutationFn: (ids: number[]) => contentAdminService.carouselReorder(ids),
        onSuccess: async () => {
            await invalidate()
            toastSuccess('排序已更新')
        },
        onError: (error: unknown) => {
            const message = getErrorText(error)
            setActionError(message)
            toastFailure(message)
        },
    })

    const handleSubmit = useCallback((event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const parsed = formSchema.safeParse(formData)
        if (!parsed.success) {
            const message = parsed.error.issues[0]?.message ?? '表单校验失败'
            setActionError(message)
            toastFailure(message)
            return
        }
        metaMutation.mutate(parsed.data)
    }, [formData, metaMutation])

    const handleDelete = useCallback((): void => {
        if (deleteTarget === null) return
        deleteMutation.mutate(deleteTarget.id)
    }, [deleteTarget, deleteMutation])

    const handlePublish = useCallback((item: AdminCarouselItem): void => {
        const status = item.status === 'published' ? 'draft' : 'published'
        publishMutation.mutate({ id: item.id, status })
    }, [publishMutation])

    const moveCarousel = useCallback((id: number, offset: -1 | 1): void => {
        const ids = items.map((item) => item.id)
        const index = ids.indexOf(id)
        const target = index + offset
        if (index < 0 || target < 0 || target >= ids.length) return
        const next = [...ids]
        const current = next[index]
        next[index] = next[target]
        next[target] = current
        reorderMutation.mutate(next)
    }, [items, reorderMutation])

    const handleMoveUp = useCallback((id: number): void => moveCarousel(id, -1), [moveCarousel])
    const handleMoveDown = useCallback((id: number): void => moveCarousel(id, 1), [moveCarousel])

    return {
        isOpen,
        editingItem,
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openEdit,
        closeEdit: close,
        handleSubmit,
        handleDelete,
        handlePublish,
        handleMoveUp,
        handleMoveDown,
        isPending: metaMutation.isPending || publishMutation.isPending || reorderMutation.isPending,
        isDeleting: deleteMutation.isPending,
        actionError,
    }
}
