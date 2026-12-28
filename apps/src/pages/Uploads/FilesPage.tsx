/**
 * 文件管理页：展示存储用量，按模块/关键词筛选文件，支持直传上传、查看详情与删除。
 * 复用约定：数据与操作由 useFiles、useFileUpload 提供；模块与标签取自 file.contracts。
 * 关键约束：上传归入当前所选模块，仅支持 5 类图片；被引用文件删除由服务端 409 拒绝。
 */
'use client'

import { useRef, useState, type ChangeEvent, type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import { FILE_MODULE_LABELS, type FileItem, type FileModule } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { useFiles } from './hook/useFiles'
import { useFileUpload } from './hook/useFileUpload'
import { FileDeleteDialog } from './layout/FileDeleteDialog'
import { FileDetailDialog } from './layout/FileDetailDialog'
import { FilesTable } from './layout/FilesTable'

const FILE_MODULES: readonly FileModule[] = ['avatar', 'product', 'doc', 'attachment']
const UPLOAD_MODULE_ITEMS = FILE_MODULES.map((module) => ({
    value: module,
    label: FILE_MODULE_LABELS[module],
}))
const MODULE_FILTER_ITEMS = [{ value: 'all', label: '全部模块' }, ...UPLOAD_MODULE_ITEMS]

function toFileModule(value: string): FileModule | null {
    return FILE_MODULES.find((module) => module === value) ?? null
}

export default function FilesPage(): ReactElement {
    const fileInput = useRef<HTMLInputElement | null>(null)
    const [uploadModule, setUploadModule] = useState<FileModule>('attachment')
    const [deleteTarget, setDeleteTarget] = useState<FileItem | null>(null)
    const {
        items,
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
    const pageMessage = error ?? actionError

    const handleModuleFilterChange = (value: string | null): void => {
        if (value === null) return
        if (value === 'all') {
            setModuleFilter(undefined)
            return
        }
        const module = toFileModule(value)
        if (module !== null) setModuleFilter(module)
    }

    const handleUploadModuleChange = (value: string | null): void => {
        if (value === null) return
        const module = toFileModule(value)
        if (module !== null) setUploadModule(module)
    }

    const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
        const file = event.target.files?.[0]
        if (file !== undefined) void upload(file, uploadModule)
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
                    <Select items={UPLOAD_MODULE_ITEMS} value={uploadModule} onValueChange={handleUploadModuleChange}>
                        <SelectTrigger className="w-32">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {FILE_MODULES.map((module) => (
                                <SelectItem key={module} value={module}>
                                    {FILE_MODULE_LABELS[module]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Input
                        ref={fileInput}
                        type="file"
                        accept={ALLOWED_MEDIA_MIMES.join(',')}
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
                                            {FILE_MODULE_LABELS[entry.module]} {entry.fileCount} 个 ·{' '}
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
                    <Select items={MODULE_FILTER_ITEMS} value={moduleFilter ?? 'all'} onValueChange={handleModuleFilterChange}>
                        <SelectTrigger className="w-36">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部模块</SelectItem>
                            {FILE_MODULES.map((module) => (
                                <SelectItem key={module} value={module}>
                                    {FILE_MODULE_LABELS[module]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <FilesTable
                    items={items}
                    isLoading={isLoading}
                    onDetail={openDetail}
                    onDelete={setDeleteTarget}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <FileDetailDialog
                    open={isDetailOpen}
                    detail={detail}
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
            </AppContent>
        </AppPage>
    )
}
