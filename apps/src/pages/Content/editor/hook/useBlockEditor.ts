/**
 * 块编辑器状态 Hook：把 reducer 包装为稳定的操作回调，供页面与块组件调用。
 * 复用约定：文档、选区与历史全部来自 model/commands 的 editorReducer，本 Hook 只负责生成 id、时间戳与绑定回调。
 * 关键约束：回调经 useCallback 保持引用稳定；不在此处接触 DOM 与网络。
 */
'use client'

import { useCallback, useReducer } from 'react'
import type { EditorState } from '../model/commands'
import type { Block, BlockDocument, CaretRequest } from '../model/types'
import { createEditorState, editorReducer } from '../model/commands'
import { createBlockId } from '../model/ids'

export interface UseBlockEditorResult {
    doc: BlockDocument
    selectedId: string | null
    editingId: string | null
    pendingCaret: CaretRequest | null
    canUndo: boolean
    canRedo: boolean
    isDirty: boolean
    selectBlock: (id: string | null) => void
    stopEditing: () => void
    consumeCaret: () => void
    insertBlock: (block: Block, afterId: string | null) => void
    updateBlock: (block: Block) => void
    removeBlock: (id: string) => void
    moveBlock: (id: string, beforeId: string | null) => void
    splitBlock: (id: string, offset: number) => void
    mergePrevBlock: (id: string) => void
    mergeNextBlock: (id: string) => void
    undo: () => void
    redo: () => void
}

export const useBlockEditor = (initialMarkdown: string, isCreateMode = false): UseBlockEditorResult => {
    const [state, dispatch] = useReducer(
        editorReducer,
        { initialMarkdown, isCreateMode },
        (init): EditorState => {
            const base = createEditorState(init.initialMarkdown)
            if (!init.isCreateMode) return base
            const first = base.doc.blocks[0]
            return editorReducer(base, { type: 'select', id: first.id })
        },
    )

    const selectBlock = useCallback((id: string | null): void => {
        dispatch({ type: 'select', id })
    }, [])

    const stopEditing = useCallback((): void => {
        dispatch({ type: 'stopEditing' })
    }, [])

    const consumeCaret = useCallback((): void => {
        dispatch({ type: 'consumeCaret' })
    }, [])

    const insertBlock = useCallback((block: Block, afterId: string | null): void => {
        dispatch({ type: 'insert', block, afterId })
    }, [])

    const updateBlock = useCallback((block: Block): void => {
        dispatch({ type: 'update', id: block.id, block, at: Date.now() })
    }, [])

    const removeBlock = useCallback((id: string): void => {
        dispatch({ type: 'remove', id })
    }, [])

    const moveBlock = useCallback((id: string, beforeId: string | null): void => {
        dispatch({ type: 'move', id, beforeId })
    }, [])

    const splitBlock = useCallback((id: string, offset: number): void => {
        dispatch({ type: 'split', id, offset, newId: createBlockId() })
    }, [])

    const mergePrevBlock = useCallback((id: string): void => {
        dispatch({ type: 'mergePrev', id })
    }, [])

    const mergeNextBlock = useCallback((id: string): void => {
        dispatch({ type: 'mergeNext', id })
    }, [])

    const undo = useCallback((): void => {
        dispatch({ type: 'undo' })
    }, [])

    const redo = useCallback((): void => {
        dispatch({ type: 'redo' })
    }, [])

    return {
        doc: state.doc,
        selectedId: state.selectedId,
        editingId: state.editingId,
        pendingCaret: state.pendingCaret,
        canUndo: state.past.length > 0,
        canRedo: state.future.length > 0,
        isDirty: state.isDirty,
        selectBlock,
        stopEditing,
        consumeCaret,
        insertBlock,
        updateBlock,
        removeBlock,
        moveBlock,
        splitBlock,
        mergePrevBlock,
        mergeNextBlock,
        undo,
        redo,
    }
}
