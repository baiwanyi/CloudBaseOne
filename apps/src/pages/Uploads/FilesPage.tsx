/**
 * 文件管理页：展示存储用量，按模块/关键词筛选文件，支持直传上传、查看详情、删除与模块目录管理。
 * 复用约定：数据与操作由 useFiles、useFileUpload、useFileModuleAdmin 提供；模块选项与标签取自服务端公开目录 /service/file/modules，声明目录取自注册上下文。
 * 关键约束：上传归入当前所选模块并按该模块策略预检；被引用文件/模块删除由服务端 409 拒绝。
 */
'use client'

import { useMemo, useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { useUploadPolicy } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useAppRegister } from '@apps/register/context'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import type { FileItem, FileModule } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { useFileModuleAdmin } from './hook/useFileModuleAdmin'
import { useFiles } from './hook/useFiles'
import { useFileUpload } from './hook/useFileUpload'
import { FileDeleteDialog } from './layout/FileDeleteDialog'
import { FileDetailDialog } from './layout/FileDetailDialog'
import { FileModuleManagerDialog } from './layout/FileModuleManagerDialog'
import { FilesTable } from './layout/FilesTable'

export default function FilesPage(): ReactElement {
    const fileInput = useRef<HTMLInputElement | null>(null)
    const [uploadModule, setUploadModule] = useState<FileModule>('attachment')
    const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null)
    const [isModuleManagerOpen, setModuleManagerOpen] = useState(false)
    const { fileModules: declaredModules } = useAppRegister()
    const {
        items,
        modules,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        moduleFilter,
        setModuleFilter,
        keyword,
        setKeyword,
        usage,
        detail,
        isDetailLoading,
        isDetailOpen,
        openDetail,
        closeDetail,
        handleDelete,
        isDeleting,
        actionError,
    } = useFiles()
    const { upload, isUploading } = useFileUpload()
    const moduleAdmin = useFileModuleAdmin()
    const pageMessage = error ?? actionError
    const uploadModuleItems = useMemo(() => modules.map((item) => ({ value: item.key, label: item.label })), [modules])
    const moduleFilterItems = useMemo(
        () => [{ value: 'all', label: '全部模块' }, ...uploadModuleItems],
        [uploadModuleItems],
    )
    const moduleLabels = useMemo(() => new Map(modules.map((item) => [item.key, item.label])), [modules])
    const activeUploadModule = modules.some((item) => item.key === uploadModule)
        ? uploadModule
        : (modules[0]?.key ?? 'attachment')
    const { policy: uploadPolicy } = useUploadPolicy(activeUploadModule)

    const handleModuleFilterChange = (value: string | null): void => {
        if (value === null) return
        if (value === 'all') {
            setModuleFilter(undefined)
            return
        }
        const matched = uploadModuleItems.find((item) => item.value === value)
        if (matched !== undefined) setModuleFilter(matched.value)
    }

    const handleUploadModuleChange = (value: string | null): void => {
        if (value === null) return
        const matched = uploadModuleItems.find((item) => item.value === value)
        if (matched !== undefined) setUploadModule(matched.value)
    }

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
        const file = event.target.files?.[0]
        if (file !== undefined) void upload(file, activeUploadModule)
        event.target.value = ''
    }

    const handleConfirmDelete = (): void => {
        if (deleteTarget !== null) handleDelete(deleteTarget.id)
        setDeleteTarget(null)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>文件管理</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => setModuleManagerOpen(true)}>
                        模块管理
                    </Button>
                    <Select
                        items={uploadModuleItems}
                        value={activeUploadModule}
                        onValueChange={handleUploadModuleChange}
                    >
                        <SelectTrigger className="w-32">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {uploadModuleItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                    {item.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Input
                        ref={fileInput}
                        type="file"
                        accept={(uploadPolicy?.allowedMimes ?? ALLOWED_MEDIA_MIMES).join(',')}
                        className="hidden"
                        onChange={handleFileChange}
                    />
                    <Button disabled={isUploading} onClick={() => fileInput.current?.click()}>
                        {isUploading ? '上传中...' : '上传文件'}
                    </Button>
                </AppAction>
                <AppDescription>
                    管理直传文件与存储用量；上传经 Magic Bytes 核验后登记，被业务引用的文件不可删除
                </AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="grid gap-3 md:grid-cols-3">
                    <Card>
                        <CardHeader>
                            <CardTitle>文件总数</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-semibold">{usage?.totalFiles ?? 0}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader>
                            <CardTitle>存储占用</CardTitle>
                        </CardHeader>
                        <CardContent>
                            <p className="text-2xl font-semibold">{formatFileSize(usage?.totalSizeBytes ?? 0)}</p>
                        </CardContent>
                    </Card>
                    <Card>
                        <CardHeader>
                            <CardTitle>模块分布</CardTitle>
                        </CardHeader>
                        <CardContent>
                            {usage === null || usage.byModule.length === 0 ? (
                                <p className="text-sm text-muted-foreground">暂无记录</p>
                            ) : (
                                <div className="flex flex-wrap gap-2">
                                    {usage.byModule.map((entry) => (
                                        <Badge key={entry.module} variant="secondary">
                                            {moduleLabels.get(entry.module) ?? entry.module} {entry.fileCount} 个 ·{' '}
                                            {formatFileSize(entry.sizeBytes)}
                                        </Badge>
                                    ))}
                                </div>
                            )}
                        </CardContent>
                    </Card>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        className="max-w-56"
                        placeholder="搜索文件名或存储名..."
                        value={keyword}
                        onChange={(event) => setKeyword(event.target.value)}
                    />
                    <Select
                        items={moduleFilterItems}
                        value={moduleFilter ?? 'all'}
                        onValueChange={handleModuleFilterChange}
                    >
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {moduleFilterItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                    {item.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <FilesTable
                    items={items}
                    moduleLabels={moduleLabels}
                    isLoading={isLoading}
                    onDetail={openDetail}
                    onDelete={setDeleteTarget}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <FileDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    moduleLabels={moduleLabels}
                    isLoading={isDetailLoading}
                    onClose={closeDetail}
                />
                <FileDeleteDialog
                    open={deleteTarget !== null}
                    fileName={deleteTarget?.fileName ?? ''}
                    isDeleting={isDeleting}
                    onConfirm={handleConfirmDelete}
                    onClose={() => setDeleteTarget(null)}
                />
                <FileModuleManagerDialog
                    open={isModuleManagerOpen}
                    items={moduleAdmin.items}
                    declaredModules={declaredModules}
                    isLoading={moduleAdmin.isLoading}
                    error={moduleAdmin.error}
                    actionError={moduleAdmin.actionError}
                    isSubmitting={moduleAdmin.isSubmitting}
                    onUpsert={moduleAdmin.upsert}
                    onDelete={moduleAdmin.remove}
                    onSync={moduleAdmin.sync}
                    onClose={() => setModuleManagerOpen(false)}
                />
            </AppContent>
        </AppPage>
    )
}
