/**
 * 系统配置管理页：以会话鉴权方式查看、新增、编辑、启停与删除配置项。
 * 复用约定：数据与操作回调由 useOptions 统一提供，结构由 layout 子组件承载。
 * 关键约束：仅展示脱敏 DTO，不触碰管理密钥；secret 值留空保持原密文；所有写操作经后端会话鉴权与权限码校验。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useOptions } from './hook/useOptions'
import { useOptionsTransfer } from './hook/useOptionsTransfer'
import { usePublicOptionKeys } from './hook/usePublicOptionKeys'
import { OptionDeleteDialog } from './layout/OptionDeleteDialog'
import { OptionEditorDialog } from './layout/OptionEditorDialog'
import { OptionHistoryDialog } from './layout/OptionHistoryDialog'
import { OptionImportDialog } from './layout/OptionImportDialog'
import { OptionsTable } from './layout/OptionsTable'
import { OptionTestConnectionDialog } from './layout/OptionTestConnectionDialog'
import { PublicOptionDialog } from './layout/PublicOptionDialog'

export default function OptionsPage(): ReactElement {
    const {
        rows,
        isLoading,
        error,
        isOpen,
        editingItem,
        catalog,
        categoryKey,
        definitionKey,
        formData,
        deleteTarget,
        setDeleteTarget,
        openCreate,
        openEdit,
        close,
        closeDelete,
        handleCategoryChange,
        handleDefinitionChange,
        handleFormValueChange,
        handleFormIsPublicChange,
        handleSubmit,
        handleToggle,
        handleDelete,
        actionError,
        isSubmitting,
    } = useOptions()
    const { t } = useTranslation()
    const [historyKey, setHistoryKey] = useState<string | null>(null)
    const [isImportOpen, setImportOpen] = useState(false)
    const [isTestOpen, setTestOpen] = useState(false)
    const [isPublicDialogOpen, setPublicDialogOpen] = useState(false)
    const publicOptions = usePublicOptionKeys()
    const { handleExport, isExporting } = useOptionsTransfer()

    const pageMessage = error ?? (!isOpen && deleteTarget === null ? actionError : null)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('options.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" disabled={isExporting} onClick={handleExport}>
                        {isExporting ? t('options.page.exporting') : t('options.page.export')}
                    </Button>
                    <Button variant="outline" onClick={() => setImportOpen(true)}>
                        {t('options.page.import')}
                    </Button>
                    <Button variant="outline" onClick={() => setTestOpen(true)}>
                        {t('options.page.testConnection')}
                    </Button>
                    <Button variant="outline" onClick={() => setPublicDialogOpen(true)}>
                        {t('options.public.title')}
                    </Button>
                    <Button disabled={isSubmitting} onClick={openCreate}>
                        {t('common.create')}
                    </Button>
                </AppAction>
                <AppDescription>{t('options.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <OptionsTable
                    rows={rows}
                    isLoading={isLoading}
                    isSubmitting={isSubmitting}
                    onEdit={openEdit}
                    onToggle={handleToggle}
                    onHistory={(item) => setHistoryKey(item.key)}
                    onRequestDelete={setDeleteTarget}
                />
                <OptionEditorDialog
                    open={isOpen}
                    editing={editingItem}
                    catalog={catalog}
                    categoryKey={categoryKey}
                    definitionKey={definitionKey}
                    formData={formData}
                    error={actionError}
                    isSubmitting={isSubmitting}
                    onCategoryChange={handleCategoryChange}
                    onDefinitionChange={handleDefinitionChange}
                    onFormValueChange={handleFormValueChange}
                    onFormIsPublicChange={handleFormIsPublicChange}
                    onSubmit={handleSubmit}
                    onClose={close}
                />
                <OptionDeleteDialog
                    open={deleteTarget !== null}
                    error={actionError}
                    isSubmitting={isSubmitting}
                    onConfirm={handleDelete}
                    onClose={closeDelete}
                />
                <OptionHistoryDialog optionKey={historyKey} onClose={() => setHistoryKey(null)} />
                <OptionImportDialog open={isImportOpen} onClose={() => setImportOpen(false)} />
                <OptionTestConnectionDialog open={isTestOpen} onClose={() => setTestOpen(false)} />
                <PublicOptionDialog
                    open={isPublicDialogOpen}
                    keys={publicOptions.keys}
                    rows={rows}
                    isLoading={publicOptions.isLoading}
                    error={publicOptions.error}
                    actionError={publicOptions.actionError}
                    isSubmitting={publicOptions.isSubmitting}
                    onGrant={publicOptions.grant}
                    onRevoke={publicOptions.revoke}
                    onClose={() => setPublicDialogOpen(false)}
                />
            </AppContent>
        </AppPage>
    )
}
