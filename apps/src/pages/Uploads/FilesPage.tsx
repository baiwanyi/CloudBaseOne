/**
 * 文件管理页：展示存储用量、筛选文件列表，并提供上传、详情与删除入口。
 * 复用约定：数据与操作由 useFiles 提供，统计卡片复用 layout/FileUsageSummary，筛选工具条复用 layout/FileFilterToolbar；
 * 模块选项与标签取自服务端公开目录 /service/file/modules，上传与详情弹窗复用同目录组件，
 * 行内删除二次确认由 @packages/blocks/DeleteConfirmButton 承载。
 * 关键约束：上传优先归入 attachment 模块（目录未就绪或缺失时回落首个可用模块）并按该模块生效策略预检；被引用文件删除由服务端 409 拒绝。
 */
'use client'

import { useMemo, useState, type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Card, CardAction, CardContent, CardHeader } from '@components/ui/card'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { Button } from '@packages/components/Button'
import { useFiles } from './hook/useFiles'
import { FileDetailDialog } from './layout/FileDetailDialog'
import { FileFilterToolbar } from './layout/FileFilterToolbar'
import { FilesTable } from './layout/FilesTable'
import { FileUploadDialog } from './layout/FileUploadDialog'
import { FileUsageSummary } from './layout/FileUsageSummary'

export default function FilesPage(): ReactElement {
    const [isUploadDialogOpen, setUploadDialogOpen] = useState(false)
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
        handleRemoveFile,
    } = useFiles()
    const moduleLabels = useMemo(() => new Map(modules.map((item) => [item.key, item.label])), [modules])
    const activeUploadModule = modules.find((item) => item.key === 'attachment')?.key ?? modules[0]?.key ?? 'attachment'

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>文件管理</AppTitle>
                <AppAction>
                    <Button onClick={() => setUploadDialogOpen(true)}>上传文件</Button>
                </AppAction>
                <AppDescription>管理已上传文件与存储用量，被业务引用的文件不可删除。</AppDescription>
                {error !== null && <AppMessage title={error} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <FileUsageSummary usage={usage} moduleLabels={moduleLabels} />
                <Card>
                    <CardHeader>
                        <CardAction className="flex flex-row items-center gap-2">
                            <FileFilterToolbar
                                keyword={keyword}
                                modules={modules}
                                moduleLabels={moduleLabels}
                                selectedModules={moduleFilter}
                                onKeywordChange={setKeyword}
                                onModulesChange={setModuleFilter}
                            />
                        </CardAction>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-4">
                        <FilesTable
                            items={items}
                            moduleLabels={moduleLabels}
                            isLoading={isLoading}
                            onDetail={openDetail}
                            onDelete={handleRemoveFile}
                        />
                        <PaginationBar
                            page={page}
                            totalPages={totalPages}
                            isDisabled={isLoading}
                            onPageChange={setPage}
                        />
                    </CardContent>
                </Card>
                <FileUploadDialog
                    open={isUploadDialogOpen}
                    module={activeUploadModule}
                    onOpenChange={setUploadDialogOpen}
                />
                <FileDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    moduleLabels={moduleLabels}
                    isLoading={isDetailLoading}
                    onClose={closeDetail}
                />
            </AppContent>
        </AppPage>
    )
}
