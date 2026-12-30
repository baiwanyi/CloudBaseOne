/**
 * 编辑器顶栏：展示返回、文档标题、保存状态与撤销重做、保存操作，窄屏提供设置面板开关。
 * 复用约定：按钮统一使用 shadcn Button，图标取 @tabler/icons-react；保存与历史状态由页面传入。
 * 关键约束：保存中禁用保存按钮防重入；状态文案区分未保存与已保存。
 */
'use client'

import { IconArrowBackUp, IconArrowForwardUp, IconArrowLeft, IconCheck, IconSettings } from '@tabler/icons-react'
import { Button } from '@packages/components/Button'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface EditorTopBarProps {
    title: string
    isDirty: boolean
    isSaving: boolean
    canUndo: boolean
    canRedo: boolean
    isPanelOpen: boolean
    onBack: () => void
    onUndo: () => void
    onRedo: () => void
    onSave: () => void
    onToggleSettings: () => void
    t: EditorTranslate
}

export function EditorTopBar({
    title,
    isDirty,
    isSaving,
    canUndo,
    canRedo,
    isPanelOpen,
    onBack,
    onUndo,
    onRedo,
    onSave,
    onToggleSettings,
    t,
}: EditorTopBarProps): ReactElement {
    return (
        <header className="flex h-13 shrink-0 items-center gap-1.5 border-b border-border bg-card px-2 sm:px-3">
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground"
                aria-label={t('content.editor.back')}
                title={t('content.editor.back')}
                onClick={onBack}
            >
                <IconArrowLeft aria-hidden="true" />
            </Button>
            <span className="min-w-0 max-w-[45%] truncate text-sm font-semibold text-foreground sm:max-w-[38%]">
                {title.length > 0 ? title : t('content.editor.untitled')}
            </span>
            <span className="ml-1 hidden items-center gap-1.5 text-xs whitespace-nowrap text-muted-foreground sm:inline-flex">
                <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
                {isDirty ? t('content.editor.statusUnsaved') : t('content.editor.statusSaved')}
            </span>
            <div className="flex-1" />
            <div className="hidden items-center gap-0.5 sm:flex">
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={t('content.editor.undo')}
                    title={t('content.editor.undo')}
                    disabled={!canUndo}
                    onClick={onUndo}
                >
                    <IconArrowBackUp aria-hidden="true" />
                </Button>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="text-muted-foreground"
                    aria-label={t('content.editor.redo')}
                    title={t('content.editor.redo')}
                    disabled={!canRedo}
                    onClick={onRedo}
                >
                    <IconArrowForwardUp aria-hidden="true" />
                </Button>
            </div>
            <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground xl:hidden"
                aria-label={t('content.editor.settings')}
                title={t('content.editor.settings')}
                aria-expanded={isPanelOpen}
                onClick={onToggleSettings}
            >
                <IconSettings aria-hidden="true" />
            </Button>
            <Button type="button" size="sm" disabled={isSaving} onClick={onSave}>
                <IconCheck aria-hidden="true" />
                {t('common.save')}
            </Button>
        </header>
    )
}
