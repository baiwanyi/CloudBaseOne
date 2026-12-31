/**
 * 编辑器顶栏：展示返回、标题输入、保存状态、预览与保存操作，窄屏提供设置面板开关。
 * 复用约定：按钮统一使用 shadcn Button，标题输入使用 shadcn Input，图标取 @tabler/icons-react；保存状态由页面传入。
 * 关键约束：保存中禁用保存按钮防重入；预览按钮在保存或预览请求中进行时禁用；状态文案区分未保存与已保存；
 * 标题修改经 onTitleChange 回写文档表单；撤销重做由编辑器内置侧栏提供，顶栏不再重复渲染对应按钮。
 */
'use client'

import { IconArrowLeft, IconCheck, IconEye, IconSettings } from '@tabler/icons-react'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface EditorTopBarProps {
    title: string
    onTitleChange: (title: string) => void
    isDirty: boolean
    isSaving: boolean
    isPreviewing: boolean
    isPanelOpen: boolean
    onBack: () => void
    onSave: () => void
    onPreview: () => void
    onToggleSettings: () => void
    t: EditorTranslate
}

export function EditorTopBar({
    title,
    onTitleChange,
    isDirty,
    isSaving,
    isPreviewing,
    isPanelOpen,
    onBack,
    onSave,
    onPreview,
    onToggleSettings,
    t,
}: EditorTopBarProps): ReactElement {
    return (
        <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-border bg-card px-2 sm:px-3">
            <Button
                variant="ghost"
                size="icon"
                aria-label={t('content.editor.back')}
                tooltip={t('content.editor.back')}
                onClick={onBack}
            >
                <IconArrowLeft aria-hidden="true" />
            </Button>
            <Input
                value={title}
                onChange={(event) => onTitleChange(event.target.value)}
                placeholder={t('content.editor.untitled')}
                aria-label={t('content.label.title')}
                className="h-8 min-w-0 flex-1 border-transparent bg-transparent px-2 text-lg font-light shadow-none focus-visible:border-ring md:text-lg dark:bg-transparent"
            />
            <span className="ml-1 hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground sm:inline-flex">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                {isDirty ? t('content.editor.statusUnsaved') : t('content.editor.statusSaved')}
            </span>
            <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground xl:hidden"
                aria-label={t('content.editor.settings')}
                tooltip={t('content.editor.settings')}
                aria-expanded={isPanelOpen}
                onClick={onToggleSettings}
            >
                <IconSettings aria-hidden="true" />
            </Button>

            <Button
                variant="outline"
                size="lg"
                disabled={isSaving || isPreviewing}
                isLoading={isPreviewing}
                onClick={onPreview}
            >
                <IconEye aria-hidden="true" />
                {t('content.editor.preview')}
            </Button>
            <Button size="lg" disabled={isSaving} onClick={onSave}>
                <IconCheck aria-hidden="true" />
                {t('common.save')}
            </Button>
        </header>
    )
}
