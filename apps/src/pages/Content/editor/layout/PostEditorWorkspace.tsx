/**
 * 块编辑器工作区：组合顶栏、块画布、插入菜单与设置侧栏，并接入草稿体、拖拽、媒体选择与离开保护。
 * 复用约定：块状态与历史来自 useBlockEditor，保存走 usePostEditor，图片选择复用 useMediaPicker。
 * 关键约束：保存时把块文档序列化为 Markdown 写入既有 content；画布内快捷键统一处理撤销重做、Alt+方向移动与 Esc 退出编辑。
 */
'use client'

import { IconPlus } from '@tabler/icons-react'
import { useMemo, useRef, useState } from 'react'
import { useMediaPicker } from '@apps/hooks'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { BlockInserter } from './BlockInserter'
import { BlockItem } from './BlockItem'
import { EditorTopBar } from './EditorTopBar'
import { HeadingNav } from './HeadingNav'
import { SettingsPanel } from './SettingsPanel'
import { WordCountBadge } from './WordCountBadge'
import type { UsePostEditorResult } from '../../hook/usePostEditor'
import type { Block, InsertableBlockType } from '../model/types'
import type { EditorTranslate } from '../translate'
import type { SettingsTab } from './SettingsPanel'
import type { KeyboardEvent, ReactElement } from 'react'
import { useBlockDrag } from '../hook/useBlockDrag'
import { useBlockEditor } from '../hook/useBlockEditor'
import { useUnsavedGuard } from '../hook/useUnsavedGuard'
import { createBlockId } from '../model/ids'
import { createBlock, serializeDocument } from '../model/markdown'
import { collectOutlineItems, type OutlineItem } from '../model/outline'

export interface PostEditorWorkspaceProps {
    readonly postEditor: UsePostEditorResult
    readonly t: EditorTranslate
}

interface InserterState {
    readonly afterId: string | null
    readonly anchor: { readonly left: number; readonly top: number }
}

export function PostEditorWorkspace({ postEditor, t }: PostEditorWorkspaceProps): ReactElement {
    const blockEditor = useBlockEditor(postEditor.initialContent, postEditor.isCreate)
    const canvasRef = useRef<HTMLElement | null>(null)
    const [activeTab, setActiveTab] = useState<SettingsTab>(postEditor.isCreate ? 'block' : 'doc')
    const [isPanelOpen, setIsPanelOpen] = useState(false)
    const [inserter, setInserter] = useState<InserterState | null>(null)
    const { dragState, startDrag } = useBlockDrag({ canvasRef, onMove: blockEditor.moveBlock })
    const { requestImage, dialog } = useMediaPicker()
    const { confirmLeave } = useUnsavedGuard(blockEditor.isDirty, t('content.editor.leaveConfirm'))
    const outlineItems = useMemo(() => collectOutlineItems(blockEditor.doc), [blockEditor.doc])

    const handleBack = (): void => {
        if (!confirmLeave()) return
        postEditor.handleCancel()
    }

    const handleSave = (): void => {
        postEditor.handleSubmit(serializeDocument(blockEditor.doc))
    }

    const handleSelectBlock = (id: string): void => {
        blockEditor.selectBlock(id)
        setActiveTab('block')
    }

    const handleOutlineSelect = (item: OutlineItem): void => {
        handleSelectBlock(item.blockId)
        const canvas = canvasRef.current
        if (canvas === null) return
        const target = canvas.querySelector<HTMLElement>(`[data-block-id="${item.blockId}"]`)
        if (target === null) return
        target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }

    const handleOpenInserter = (afterId: string | null, trigger: HTMLElement): void => {
        const rect = trigger.getBoundingClientRect()
        const left = Math.min(Math.max(12, rect.right + 12), Math.max(12, window.innerWidth - 332))
        const top = Math.max(56, Math.min(rect.top - 8, window.innerHeight - 452))
        setInserter({ afterId, anchor: { left, top } })
    }

    const handleInsert = (type: InsertableBlockType): void => {
        const afterId = inserter?.afterId ?? null
        setInserter(null)
        if (type === 'image') {
            void requestImage().then((url) => {
                if (url === null) return
                const imageBlock: Block = { id: createBlockId(), type: 'image', url, alt: '', raw: '' }
                blockEditor.insertBlock(imageBlock, afterId)
            })
            return
        }
        blockEditor.insertBlock(createBlock(type), afterId)
    }

    const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
        const target = event.target
        if (target instanceof HTMLElement && target.closest('[data-editor-panel]') !== null) return
        const key = event.key.toLowerCase()
        const isModifier = event.ctrlKey || event.metaKey
        if (isModifier && key === 'z') {
            event.preventDefault()
            if (event.shiftKey) blockEditor.redo()
            else blockEditor.undo()
            return
        }
        if (isModifier && key === 'y') {
            event.preventDefault()
            blockEditor.redo()
            return
        }
        if (event.key === 'Escape' && blockEditor.editingId !== null) {
            event.preventDefault()
            blockEditor.stopEditing()
            return
        }
        if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
            const selectedId = blockEditor.selectedId
            if (selectedId === null) return
            const blocks = blockEditor.doc.blocks
            const index = blocks.findIndex((item) => item.id === selectedId)
            if (index === -1) return
            event.preventDefault()
            if (event.key === 'ArrowUp') {
                const previous = blocks[index - 1]
                if (previous !== undefined) blockEditor.moveBlock(selectedId, previous.id)
            } else {
                const afterNext = blocks[index + 2]
                blockEditor.moveBlock(selectedId, afterNext === undefined ? null : afterNext.id)
            }
        }
    }

    const selectedBlock = blockEditor.doc.blocks.find((block) => block.id === blockEditor.selectedId) ?? null

    return (
        <div
            className="flex min-h-0 flex-1 flex-col overflow-hidden -m-6 bg-background"
            onKeyDown={handleKeyDown}
        >
            <EditorTopBar
                title={postEditor.formData.title}
                isDirty={blockEditor.isDirty}
                isSaving={postEditor.isPending}
                canUndo={blockEditor.canUndo}
                canRedo={blockEditor.canRedo}
                isPanelOpen={isPanelOpen}
                onBack={handleBack}
                onUndo={blockEditor.undo}
                onRedo={blockEditor.redo}
                onSave={handleSave}
                onToggleSettings={() => setIsPanelOpen((prev) => !prev)}
                t={t}
            />
            {postEditor.actionError !== null && (
                <div className="shrink-0 px-3 pt-3">
                    <Alert title={postEditor.actionError} variant="destructive" />
                </div>
            )}
            <div className="flex min-h-0 flex-1">
                <div className="relative min-w-0 flex-1">
                    <main
                        ref={canvasRef}
                        aria-label={t('content.editor.canvas')}
                        className="h-full overflow-y-auto px-4 pt-4 pb-32 sm:px-8 lg:px-16"
                        onClick={(event) => {
                            const target = event.target
                            if (target instanceof HTMLElement && target.closest('[data-block-id]') !== null) return
                            blockEditor.selectBlock(null)
                            setActiveTab('doc')
                        }}
                    >
                        <div className="mx-auto w-full max-w-190">
                            {blockEditor.doc.blocks.map((block, index) => (
                                <BlockItem
                                    key={block.id}
                                    block={block}
                                    index={index}
                                    isSelected={blockEditor.selectedId === block.id}
                                    isEditing={blockEditor.editingId === block.id}
                                    dropPlacement={
                                        dragState !== null &&
                                        dragState.target !== null &&
                                        dragState.target.blockId === block.id
                                            ? dragState.target.placement
                                            : null
                                    }
                                    isDragging={dragState !== null && dragState.blockId === block.id}
                                    caret={
                                        blockEditor.pendingCaret !== null &&
                                        blockEditor.pendingCaret.blockId === block.id
                                            ? blockEditor.pendingCaret
                                            : null
                                    }
                                    editor={blockEditor}
                                    onSelect={handleSelectBlock}
                                    onOpenInserter={handleOpenInserter}
                                    onStartDrag={startDrag}
                                    onRequestImage={requestImage}
                                    t={t}
                                />
                            ))}
                            <Button
                                type="button"
                                variant="outline"
                                className="mt-6 h-11 w-full border-dashed text-muted-foreground hover:text-foreground"
                                onClick={(event) => {
                                    event.stopPropagation()
                                    handleOpenInserter(null, event.currentTarget)
                                }}
                            >
                                <IconPlus aria-hidden="true" />
                                {t('content.editor.addBlock')}
                            </Button>
                            <p className="mt-2 text-center text-xs text-muted-foreground">
                                {t('content.editor.hint')}
                            </p>
                        </div>
                    </main>
                    <div className="absolute top-3 right-2 z-20">
                        <HeadingNav items={outlineItems} onSelect={handleOutlineSelect} t={t} />
                    </div>
                    <WordCountBadge doc={blockEditor.doc} t={t} />
                </div>
                <SettingsPanel
                    isPanelOpen={isPanelOpen}
                    onPanelOpenChange={setIsPanelOpen}
                    activeTab={activeTab}
                    onTabChange={setActiveTab}
                    selectedBlock={selectedBlock}
                    formData={postEditor.formData}
                    onFormChange={postEditor.setFormData}
                    editor={blockEditor}
                    onRequestImage={requestImage}
                    t={t}
                />
            </div>
            {inserter !== null && (
                <BlockInserter anchor={inserter.anchor} onClose={() => setInserter(null)} onInsert={handleInsert} t={t} />
            )}
            {dialog}
        </div>
    )
}
