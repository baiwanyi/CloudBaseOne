/**
 * 系统配置管理页：以会话鉴权方式查看、新增、编辑、启停与删除配置项。
 * 复用约定：数据经 useOptionsAdmin 管理，写操作经 useOptionSubmit 防重入，结构由 layout 子组件承载。
 * 关键约束：仅展示脱敏 DTO，不触碰管理密钥；secret 值留空保持原密文；所有写操作经后端会话鉴权与权限码校验。
 */
'use client'

import { useState, type ReactElement, type SubmitEvent } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import type { OptionDto } from '@apps/services'
import { Button } from '@components/ui/button'
import { flattenOptionGroups, useOptionsAdmin } from './hook/useOptionsAdmin'
import { useOptionSubmit } from './hook/useOptionSubmit'
import { OptionDeleteDialog } from './layout/OptionDeleteDialog'
import { OptionEditorDialog } from './layout/OptionEditorDialog'
import { OptionsTable } from './layout/OptionsTable'
import type { EditorState } from './Options.types'

export default function OptionsPage(): ReactElement {
    const { groups, isLoading, error, create, update, remove, toggle } = useOptionsAdmin()
    const { t } = useTranslation()
    const { isSubmitting, actionError, clearError, run } = useOptionSubmit()
    const [editing, setEditing] = useState<EditorState | null>(null)
    const [isCreating, setIsCreating] = useState(false)
    const [deletingKey, setDeletingKey] = useState<string | null>(null)
    const [formKey, setFormKey] = useState('')
    const [formValue, setFormValue] = useState('')

    const rows: OptionDto[] = flattenOptionGroups(groups)
    const isEditorOpen = isCreating || editing !== null
    const pageMessage = error ?? (!isEditorOpen && deletingKey === null ? actionError : null)

    const closeEditor = (): void => {
        clearError()
        setIsCreating(false)
        setEditing(null)
    }

    const closeDelete = (): void => {
        clearError()
        setDeletingKey(null)
    }

    const openCreate = (): void => {
        setFormKey('')
        setFormValue('')
        clearError()
        setIsCreating(true)
    }

    const openEdit = (item: OptionDto): void => {
        setFormKey(item.key)
        setFormValue('')
        clearError()
        setEditing({ key: item.key, version: item.version, isSecret: item.isEncrypted })
    }

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const current = editing
        void run(
            () => (current ? update(current.key, formValue, current.version) : create(formKey, formValue)),
            closeEditor,
        )
    }

    const handleToggle = (item: OptionDto): void => {
        void run(() => toggle(item.key, item.version))
    }

    const handleDelete = (): void => {
        if (deletingKey === null) return
        const key = deletingKey
        void run(() => remove(key), closeDelete)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('options.title')}</AppTitle>
                <AppAction>
                    <Button disabled={isSubmitting} onClick={openCreate}>{t('common.create')}</Button>
                </AppAction>
                <AppDescription>{t('options.description')}</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <OptionsTable
                    rows={rows}
                    isLoading={isLoading}
                    isSubmitting={isSubmitting}
                    onEdit={openEdit}
                    onToggle={handleToggle}
                    onRequestDelete={setDeletingKey}
                />
                <OptionEditorDialog
                    open={isEditorOpen}
                    editing={editing}
                    formKey={formKey}
                    formValue={formValue}
                    error={actionError}
                    isSubmitting={isSubmitting}
                    onFormKeyChange={setFormKey}
                    onFormValueChange={setFormValue}
                    onSubmit={handleSubmit}
                    onClose={closeEditor}
                />
                <OptionDeleteDialog
                    open={deletingKey !== null}
                    error={actionError}
                    isSubmitting={isSubmitting}
                    onConfirm={handleDelete}
                    onClose={closeDelete}
                />
            </AppContent>
        </AppPage>
    )
}
