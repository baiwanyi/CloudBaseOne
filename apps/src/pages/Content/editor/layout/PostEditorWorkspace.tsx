/**
 * 内容编辑器工作区：组合顶栏、mdeditor 正文区、设置侧栏与离开保护。
 * 复用约定：正文与块属性经 useContentEditor 接入 mdeditor，保存走 usePostEditor.handleSubmit；
 * 顶栏、文档设置面板与离开保护沿用既有实现，预览经 useContentPreview 交给后端按激活模板渲染；
 * 大纲、字数与撤销重做由编辑器内置侧栏提供。
 * 关键约束：保存前先经 handle.getMarkdown 取回已 flush 的 Markdown 全文；预览同样先取当前 Markdown 再请求；
 * 加载完成前禁用保存与预览；Ctrl/Cmd+S 与顶栏保存按钮共用同一提交路径；返回前先 flush 再判断是否确认离开。
 */
'use client'

import { MarkdownEditor } from '@baiwanyi/mdeditor'
import { useCallback, useEffect, useState } from 'react'
import { Alert } from '@packages/components/Alert'
import { toastFailure } from '@packages/components/Toast'
import { EditorTopBar } from './EditorTopBar'
import { SettingsPanel } from './SettingsPanel'
import type { UsePostEditorResult } from '../../hook/usePostEditor'
import type { EditorTranslate } from '../translate'
import type { SettingsTab } from './SettingsTabs'
import type { EditorBlockChangeEvent } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'
import { ContentPreviewDialog } from '../../layout/ContentPreviewDialog'
import { useContentEditor } from '../hook/useContentEditor'
import { useContentPreview } from '../hook/useContentPreview'
import { useLatestRef } from '../hook/useLatestRef'
import { useUnsavedGuard } from '../hook/useUnsavedGuard'

export interface PostEditorWorkspaceProps {
    readonly postEditor: UsePostEditorResult
    readonly t: EditorTranslate
}

export function PostEditorWorkspace({ postEditor, t }: PostEditorWorkspaceProps): ReactElement {
    const { handleSubmit: submitPost, setFormData } = postEditor
    const [activeTab, setActiveTab] = useState<SettingsTab>(postEditor.isCreate ? 'block' : 'doc')
    const [isPanelOpen, setIsPanelOpen] = useState(false)
    const isPendingRef = useLatestRef(postEditor.isPending)

    const handleSubmit = useCallback(
        (content: string): void => {
            if (isPendingRef.current) return
            submitPost(content)
        },
        [isPendingRef, submitPost],
    )

    const initialPath = postEditor.isCreate ? 'content/new' : `content/${String(postEditor.formData.id ?? 'unknown')}`
    const {
        handleRef,
        options,
        isDirty: isEditorDirty,
        isLoaded,
        isReady,
        activeBlock,
        applyBlockAttrs,
        flush,
        save,
        requestImage,
        dialog,
        handleReady,
    } = useContentEditor({
        initialContent: postEditor.initialContent,
        initialPath,
        placeholder: t('content.editor.placeholder.doc'),
        onSubmit: handleSubmit,
    })

    // 顶栏状态与离开保护同时覆盖正文与文档字段两处改动
    const isDirty = isEditorDirty || postEditor.isFormDirty
    const { confirmLeave } = useUnsavedGuard(isDirty, t('content.editor.leaveConfirm'))
    const contentPreview = useContentPreview()

    // 加载完成后的块切换来自用户操作：联动侧栏切到「块」页，初始加载不触发
    useEffect(() => {
        if (!isLoaded || !isReady) return
        const handle = handleRef.current
        if (handle === null) return
        return handle.on('blockChange', ({ block }: EditorBlockChangeEvent) => {
            if (block !== null) setActiveTab('block')
        })
    }, [handleRef, isLoaded, isReady])

    const handleBack = async (): Promise<void> => {
        const didFlush = await flush()
        if (!confirmLeave(didFlush)) return
        postEditor.handleCancel()
    }

    const handleSave = (): void => {
        void save()
    }

    const handlePreview = async (): Promise<void> => {
        const handle = handleRef.current
        if (handle === null || !isLoaded || !isReady) return
        try {
            const content = await handle.getMarkdown()
            contentPreview.openPreview({
                postType: postEditor.formData.postType,
                title: postEditor.formData.title,
                slug: postEditor.formData.slug,
                excerpt: postEditor.formData.excerpt,
                content,
            })
        } catch (error) {
            toastFailure(
                error instanceof Error && error.message.length > 0 ? error.message : t('content.toast.previewFailed'),
            )
        }
    }
    const handleTitleChange = useCallback(
        (title: string): void => {
            setFormData((prev) => ({ ...prev, title }))
        },
        [setFormData],
    )

    return (
        <div className="absolute inset-0 flex min-h-0 flex-col overflow-hidden bg-background">
            <EditorTopBar
                title={postEditor.formData.title}
                onTitleChange={handleTitleChange}
                isDirty={isDirty}
                isSaving={postEditor.isPending || !isLoaded || !isReady}
                isPreviewing={contentPreview.isPreviewing}
                isPanelOpen={isPanelOpen}
                onBack={() => {
                    void handleBack()
                }}
                onSave={handleSave}
                onPreview={() => {
                    void handlePreview()
                }}
                onToggleSettings={() => setIsPanelOpen((prev) => !prev)}
                t={t}
            />
            {postEditor.actionError !== null && (
                <div className="shrink-0 px-3 pt-3">
                    <Alert title={postEditor.actionError} variant="destructive" />
                </div>
            )}
            <div className="flex min-h-0 flex-1">
                <section aria-label={t('content.editor.canvas')} className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <MarkdownEditor ref={handleRef} options={options} onReady={handleReady} />
                </section>
                <SettingsPanel
                    isPanelOpen={isPanelOpen}
                    onPanelOpenChange={setIsPanelOpen}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    activeBlock={activeBlock}
                    onApplyBlockAttrs={applyBlockAttrs}
                    formData={postEditor.formData}
                    onFormChange={postEditor.setFormData}
                    onRequestImage={requestImage}
                    t={t}
                />
            </div>
            {dialog}
            <ContentPreviewDialog preview={contentPreview.preview} onClose={contentPreview.closePreview} />
        </div>
    )
}
