/**
 * 系统配置写操作 Hook：封装目录选择、增删改启停、表单弹窗与操作回调。
 * 复用约定：弹窗状态由 useFormDialog 管理，可添加目录由 buildOptionCatalog 生成，写操作成功后按资源键失效缓存。
 * 关键约束：仅从目录选择未创建的配置项；提交前按值类型校验；编辑 secret 留空保持原密文，失败信息保留原文并向用户展示。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type Dispatch, type SetStateAction, type SubmitEvent } from 'react'
import { useTranslation } from '@apps/hooks'
import { useFormDialog } from '@apps/hooks/useFormDialog'
import { useAppRegister } from '@apps/register/context'
import { optionsAdminService, type OptionDto } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { OptionDefinition } from '@packages/contracts'
import type { EditorState, OptionFormData } from '../Options.types'
import { buildOptionCatalog, GENERAL_GROUP_KEY, validateFormValue, type OptionCatalogGroup } from '../optionCatalog'

export interface UseOptionsMutationsResult {
    isOpen: boolean
    editingItem: EditorState | null
    catalog: readonly OptionCatalogGroup[]
    categoryKey: string
    definitionKey: string
    formData: OptionFormData
    setFormData: Dispatch<SetStateAction<OptionFormData>>
    deleteTarget: string | null
    setDeleteTarget: (key: string | null) => void
    openCreate: () => void
    openEdit: (item: OptionDto) => void
    close: () => void
    closeDelete: () => void
    handleCategoryChange: (key: string) => void
    handleDefinitionChange: (key: string) => void
    handleFormValueChange: (value: string) => void
    handleFormIsPublicChange: (isPublic: boolean) => void
    handleSubmit: (event?: SubmitEvent<HTMLFormElement>) => void
    handleToggle: (item: OptionDto) => void
    handleDelete: () => void
    actionError: string | null
    clearError: () => void
    isPending: boolean
    isDeleting: boolean
    isSubmitting: boolean
}

const INITIAL_FORM: OptionFormData = {
    key: '',
    value: '',
    group: GENERAL_GROUP_KEY,
    valueType: 'string',
    desc: '',
    defaultValue: '',
    candidates: [],
    isPublic: false,
}

const buildFormFromDefinition = (definition?: OptionDefinition): OptionFormData =>
    definition === undefined
        ? INITIAL_FORM
        : {
              key: definition.key,
              value: definition.defaultValue ?? '',
              group: definition.group,
              valueType: definition.valueType,
              desc: definition.desc,
              defaultValue: definition.defaultValue ?? '',
              candidates: definition.candidates ?? [],
              isPublic: false,
          }

const mapEditorToForm = (item: EditorState): OptionFormData => ({
    ...INITIAL_FORM,
    key: item.key,
    value: '',
    group: item.group,
    valueType: item.valueType,
    desc: item.desc ?? '',
    defaultValue: item.defaultValue ?? '',
    candidates: item.candidates ?? [],
})

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useOptionsMutations = (existingRows: readonly OptionDto[]): UseOptionsMutationsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const { menuGroups, moduleOptions } = useAppRegister()
    const catalog = useMemo(
        () =>
            buildOptionCatalog(
                menuGroups ?? [],
                moduleOptions,
                existingRows.map((row) => row.key),
            ),
        [menuGroups, moduleOptions, existingRows],
    )
    const [categoryKey, setCategoryKey] = useState('')
    const [definitionKey, setDefinitionKey] = useState('')
    const activeGroup = catalog.find((group) => group.key === categoryKey) ?? catalog[0] ?? null
    const activeDefinition = activeGroup?.items.find((item) => item.key === definitionKey) ?? activeGroup?.items[0]
    const { isOpen, editingItem, formData, setFormData, openCreate, openEdit, close } = useFormDialog<
        EditorState,
        OptionFormData
    >(INITIAL_FORM, mapEditorToForm)
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)

    const clearError = (): void => setActionError(null)

    const handleMutationSuccess = async (message: string, after?: () => void): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['options'] })
        clearError()
        after?.()
        toastSuccess(message)
    }

    const handleMutationError = (error: unknown): void => {
        const message = getErrorText(error, t('common.failed'))
        setActionError(message)
        toastFailure(message)
    }

    const createMutation = useMutation({
        mutationFn: (data: OptionFormData) =>
            optionsAdminService.create({
                key: data.key,
                value: data.value,
                group: data.group,
                valueType: data.valueType,
                ...(data.defaultValue.length > 0 ? { defaultValue: data.defaultValue } : {}),
                ...(data.candidates.length > 0 ? { candidates: data.candidates } : {}),
                desc: data.desc,
                encrypt: data.valueType === 'secret',
                isPublic: data.isPublic && data.valueType !== 'secret',
            }),
        onSuccess: () => handleMutationSuccess(t('options.toast.created'), close),
        onError: handleMutationError,
    })

    const updateMutation = useMutation({
        mutationFn: ({ key, value, version }: { key: string; value: string; version: number }) =>
            optionsAdminService.update(key, value, version),
        onSuccess: () => handleMutationSuccess(t('options.toast.updated'), close),
        onError: handleMutationError,
    })

    const removeMutation = useMutation({
        mutationFn: (key: string) => optionsAdminService.remove(key),
        onSuccess: async () => {
            await handleMutationSuccess(t('options.toast.deleted'), () => setDeleteTarget(null))
        },
        onError: handleMutationError,
    })

    const toggleMutation = useMutation({
        mutationFn: ({ key, version }: { key: string; version: number }) => optionsAdminService.toggle(key, version),
        onSuccess: () => handleMutationSuccess(t('options.toast.statusUpdated')),
        onError: handleMutationError,
    })

    const handleOpenCreate = (): void => {
        clearError()
        const firstGroup = catalog[0] ?? null
        const firstDefinition = firstGroup?.items[0]
        setCategoryKey(firstGroup?.key ?? '')
        setDefinitionKey(firstDefinition?.key ?? '')
        openCreate()
        setFormData(buildFormFromDefinition(firstDefinition))
    }

    const handleOpenEdit = (item: OptionDto): void => {
        clearError()
        const editor: EditorState = {
            key: item.key,
            version: item.version,
            isSecret: item.isEncrypted,
            valueType: item.valueType,
            group: item.group,
            desc: item.desc,
            ...(item.defaultValue === undefined ? {} : { defaultValue: item.defaultValue }),
            ...(item.candidates === undefined ? {} : { candidates: item.candidates }),
        }
        openEdit(editor, mapEditorToForm(editor))
    }

    const handleClose = (): void => {
        clearError()
        close()
    }

    const handleCloseDelete = (): void => {
        clearError()
        setDeleteTarget(null)
    }

    const handleCategoryChange = (key: string): void => {
        const group = catalog.find((item) => item.key === key)
        const definition = group?.items[0]
        setCategoryKey(key)
        setDefinitionKey(definition?.key ?? '')
        setFormData(buildFormFromDefinition(definition))
    }

    const handleDefinitionChange = (key: string): void => {
        const definition = activeGroup?.items.find((item) => item.key === key)
        setDefinitionKey(key)
        setFormData(buildFormFromDefinition(definition))
    }

    const handleFormValueChange = (value: string): void => {
        setFormData((prev) => ({ ...prev, value }))
    }

    const handleFormIsPublicChange = (isPublic: boolean): void => {
        setFormData((prev) => ({ ...prev, isPublic }))
    }

    const handleSubmit = (event?: SubmitEvent<HTMLFormElement>): void => {
        event?.preventDefault()
        if (editingItem) {
            const isKeepSecret = editingItem.isSecret && formData.value.trim().length === 0
            if (!isKeepSecret) {
                const errorKey = validateFormValue(formData.value, editingItem.valueType, editingItem.candidates ?? [])
                if (errorKey !== null) {
                    const message = t(errorKey)
                    setActionError(message)
                    toastFailure(message)
                    return
                }
            }
            updateMutation.mutate({ key: editingItem.key, value: formData.value, version: editingItem.version })
            return
        }
        if (formData.key.trim().length === 0) {
            const message = t('options.error.selectFirst')
            setActionError(message)
            toastFailure(message)
            return
        }
        const errorKey = validateFormValue(formData.value, formData.valueType, formData.candidates)
        if (errorKey !== null) {
            const message = t(errorKey)
            setActionError(message)
            toastFailure(message)
            return
        }
        createMutation.mutate(formData)
    }

    const handleToggle = (item: OptionDto): void => {
        toggleMutation.mutate({ key: item.key, version: item.version })
    }

    const handleDelete = (): void => {
        if (deleteTarget === null) return
        removeMutation.mutate(deleteTarget)
    }

    const isPending = createMutation.isPending || updateMutation.isPending || toggleMutation.isPending
    const isDeleting = removeMutation.isPending

    return {
        isOpen,
        editingItem,
        catalog,
        categoryKey: activeGroup?.key ?? '',
        definitionKey: activeDefinition?.key ?? '',
        formData,
        setFormData,
        deleteTarget,
        setDeleteTarget,
        openCreate: handleOpenCreate,
        openEdit: handleOpenEdit,
        close: handleClose,
        closeDelete: handleCloseDelete,
        handleCategoryChange,
        handleDefinitionChange,
        handleFormValueChange,
        handleFormIsPublicChange,
        handleSubmit,
        handleToggle,
        handleDelete,
        actionError,
        clearError,
        isPending,
        isDeleting,
        isSubmitting: isPending || isDeleting,
    }
}
