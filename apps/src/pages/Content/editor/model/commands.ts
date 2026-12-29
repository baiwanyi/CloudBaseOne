/**
 * 块编辑器状态机：以不可变块文档为核心，处理选中、编辑、增删、拆分合并与撤销重做。
 * 复用约定：纯 reducer，不接触 DOM 与计时器；连续文本编辑按时间窗合并为一条历史，序列化交给 markdown 模块。
 * 关键约束：文档始终保留至少一个块；只能删除或合并可合并的文本块；撤销重做后清空编辑态与光标请求。
 */

import { createBlockId } from './ids'
import { createEmptyParagraph, isBlankBlock, normalizeBlock, parseMarkdown } from './markdown'
import type { Block, BlockDocument, CaretRequest } from './types'

/** 历史栈上限：超出后丢弃最早的快照 */
export const HISTORY_LIMIT = 100

/** 连续编辑合并窗口（毫秒）：同一块在该窗口内的 update 合并为一条历史 */
export const HISTORY_MERGE_WINDOW_MS = 800

export interface EditorState {
    readonly doc: BlockDocument
    readonly selectedId: string | null
    readonly editingId: string | null
    readonly pendingCaret: CaretRequest | null
    readonly past: readonly BlockDocument[]
    readonly future: readonly BlockDocument[]
    readonly isDirty: boolean
    readonly lastEdit: { readonly blockId: string; readonly at: number } | null
}

export interface SelectAction {
    readonly type: 'select'
    readonly id: string | null
}

export interface StopEditingAction {
    readonly type: 'stopEditing'
}

export interface ConsumeCaretAction {
    readonly type: 'consumeCaret'
}

export interface InsertAction {
    readonly type: 'insert'
    readonly block: Block
    readonly afterId: string | null
}

export interface UpdateAction {
    readonly type: 'update'
    readonly id: string
    readonly block: Block
    readonly at: number
}

export interface RemoveAction {
    readonly type: 'remove'
    readonly id: string
}

export interface MoveAction {
    readonly type: 'move'
    readonly id: string
    readonly beforeId: string | null
}

export interface SplitAction {
    readonly type: 'split'
    readonly id: string
    readonly offset: number
    readonly newId: string
}

export interface MergePrevAction {
    readonly type: 'mergePrev'
    readonly id: string
}

export interface MergeNextAction {
    readonly type: 'mergeNext'
    readonly id: string
}

export interface UndoAction {
    readonly type: 'undo'
}

export interface RedoAction {
    readonly type: 'redo'
}

export type EditorAction =
    | SelectAction
    | StopEditingAction
    | ConsumeCaretAction
    | InsertAction
    | UpdateAction
    | RemoveAction
    | MoveAction
    | SplitAction
    | MergePrevAction
    | MergeNextAction
    | UndoAction
    | RedoAction

/** 进入编辑态后展示文本域的块类型：图片与分隔线没有可编辑文本 */
export const isEditableBlock = (block: Block): boolean => block.type !== 'image' && block.type !== 'divider'

/** 解析正文为编辑器初始状态：空正文兜底为一个空段落，保证画布至少有一块 */
export const createEditorState = (
    markdown: string,
    createId: (() => string) = createBlockId,
): EditorState => {
    const parsed = parseMarkdown(markdown, createId)
    const blocks = parsed.length > 0 ? parsed : [createEmptyParagraph(createId)]
    return {
        doc: { blocks },
        selectedId: null,
        editingId: null,
        pendingCaret: null,
        past: [],
        future: [],
        isDirty: false,
        lastEdit: null,
    }
}

const pushHistory = (past: readonly BlockDocument[], doc: BlockDocument): readonly BlockDocument[] => {
    const next = [...past, doc]
    return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next
}

/** 尝试把相邻两块合并为一块；类型不同或不可合并时返回 null */
const mergeBlocks = (left: Block, right: Block): Block | null => {
    if (left.type === 'paragraph' && right.type === 'paragraph') {
        return normalizeBlock({ ...left, text: left.text + right.text })
    }
    if (left.type === 'quote' && right.type === 'quote') {
        return normalizeBlock({ ...left, text: left.text + right.text })
    }
    if (left.type === 'heading' && right.type === 'heading' && left.level === right.level) {
        return normalizeBlock({ ...left, text: left.text + right.text })
    }
    if (left.type === 'list' && right.type === 'list' && left.ordered === right.ordered) {
        return normalizeBlock({ ...left, items: [...left.items, ...right.items] })
    }
    if (left.type === 'code' && right.type === 'code') {
        return normalizeBlock({ ...left, code: `${left.code}\n${right.code}` })
    }
    if (left.type === 'raw' && right.type === 'raw') {
        return normalizeBlock({ ...left, markdown: `${left.markdown}\n\n${right.markdown}` })
    }
    return null
}

/** 合并成功后选中目标块的辅助补丁 */
const selectAfterMerge = (block: Block): Pick<EditorState, 'selectedId' | 'editingId' | 'pendingCaret'> => {
    if (!isEditableBlock(block)) {
        return { selectedId: block.id, editingId: null, pendingCaret: null }
    }
    return {
        selectedId: block.id,
        editingId: block.id,
        pendingCaret: { blockId: block.id, offset: 'end' },
    }
}

export const editorReducer = (state: EditorState, action: EditorAction): EditorState => {
    switch (action.type) {
        case 'select': {
            if (action.id === null) {
                return { ...state, selectedId: null, editingId: null, pendingCaret: null }
            }
            const block = state.doc.blocks.find((item) => item.id === action.id)
            if (block === undefined) return state
            if (isEditableBlock(block)) {
                return {
                    ...state,
                    selectedId: block.id,
                    editingId: block.id,
                    pendingCaret: { blockId: block.id, offset: 'end' },
                }
            }
            return { ...state, selectedId: block.id, editingId: null, pendingCaret: null }
        }
        case 'stopEditing':
            if (state.editingId === null && state.pendingCaret === null) return state
            return { ...state, editingId: null, pendingCaret: null }
        case 'consumeCaret':
            if (state.pendingCaret === null) return state
            return { ...state, pendingCaret: null }
        case 'insert': {
            const nextBlock = normalizeBlock(action.block)
            const anchorIndex =
                action.afterId === null
                    ? -1
                    : state.doc.blocks.findIndex((item) => item.id === action.afterId)
            const insertAt = anchorIndex === -1 ? state.doc.blocks.length : anchorIndex + 1
            const blocks = [
                ...state.doc.blocks.slice(0, insertAt),
                nextBlock,
                ...state.doc.blocks.slice(insertAt),
            ]
            const isEditable = isEditableBlock(nextBlock)
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                selectedId: nextBlock.id,
                editingId: isEditable ? nextBlock.id : null,
                pendingCaret: isEditable ? { blockId: nextBlock.id, offset: 0 } : null,
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'update': {
            const index = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (index === -1) return state
            const nextBlock = normalizeBlock(action.block)
            const current = state.doc.blocks[index]
            if (nextBlock.raw === current.raw) return state
            const blocks = [
                ...state.doc.blocks.slice(0, index),
                nextBlock,
                ...state.doc.blocks.slice(index + 1),
            ]
            const isMerged =
                state.lastEdit !== null &&
                state.lastEdit.blockId === action.id &&
                action.at - state.lastEdit.at < HISTORY_MERGE_WINDOW_MS
            return {
                ...state,
                doc: { blocks },
                past: isMerged ? state.past : pushHistory(state.past, state.doc),
                future: [],
                isDirty: true,
                lastEdit: { blockId: action.id, at: action.at },
            }
        }
        case 'remove': {
            if (state.doc.blocks.length <= 1) return state
            const index = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (index === -1) return state
            const blocks = [
                ...state.doc.blocks.slice(0, index),
                ...state.doc.blocks.slice(index + 1),
            ]
            const neighbor = index < blocks.length ? blocks[index] : blocks[index - 1]
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                selectedId: neighbor.id,
                editingId: null,
                pendingCaret: null,
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'move': {
            if (action.beforeId === action.id) return state
            const fromIndex = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (fromIndex === -1) return state
            const moving = state.doc.blocks[fromIndex]
            const remaining = state.doc.blocks.filter((item) => item.id !== action.id)
            let insertAt = remaining.length
            if (action.beforeId !== null) {
                const beforeIndex = remaining.findIndex((item) => item.id === action.beforeId)
                if (beforeIndex !== -1) insertAt = beforeIndex
            }
            const blocks = [
                ...remaining.slice(0, insertAt),
                moving,
                ...remaining.slice(insertAt),
            ]
            const isSameOrder = blocks.every((item, idx) => item.id === state.doc.blocks[idx]?.id)
            if (isSameOrder) return state
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'split': {
            const index = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (index === -1) return state
            const current = state.doc.blocks[index]
            if (current.type !== 'heading' && current.type !== 'paragraph' && current.type !== 'quote') {
                return state
            }
            const offset = Math.max(0, Math.min(action.offset, current.text.length))
            const head = current.text.slice(0, offset)
            const tail = current.text.slice(offset)
            const headBlock = normalizeBlock({ ...current, text: head })
            const nextBlock: Block =
                current.type === 'quote'
                    ? normalizeBlock({ id: action.newId, type: 'quote' as const, text: tail, raw: '' })
                    : normalizeBlock({ id: action.newId, type: 'paragraph' as const, text: tail, raw: '' })
            const blocks = [
                ...state.doc.blocks.slice(0, index),
                headBlock,
                nextBlock,
                ...state.doc.blocks.slice(index + 1),
            ]
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                selectedId: action.newId,
                editingId: action.newId,
                pendingCaret: { blockId: action.newId, offset: 0 },
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'mergePrev': {
            const index = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (index <= 0) return state
            const current = state.doc.blocks[index]
            const previous = state.doc.blocks[index - 1]
            if (isBlankBlock(current)) {
                const blocks = [
                    ...state.doc.blocks.slice(0, index),
                    ...state.doc.blocks.slice(index + 1),
                ]
                return {
                    ...state,
                    doc: { blocks },
                    past: pushHistory(state.past, state.doc),
                    future: [],
                    ...selectAfterMerge(previous),
                    isDirty: true,
                    lastEdit: null,
                }
            }
            const merged = mergeBlocks(previous, current)
            if (merged === null) return state
            const blocks = [
                ...state.doc.blocks.slice(0, index - 1),
                merged,
                ...state.doc.blocks.slice(index + 1),
            ]
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                ...selectAfterMerge(merged),
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'mergeNext': {
            const index = state.doc.blocks.findIndex((item) => item.id === action.id)
            if (index === -1 || index >= state.doc.blocks.length - 1) return state
            const current = state.doc.blocks[index]
            const next = state.doc.blocks[index + 1]
            if (isBlankBlock(next)) {
                const blocks = [
                    ...state.doc.blocks.slice(0, index + 1),
                    ...state.doc.blocks.slice(index + 2),
                ]
                return {
                    ...state,
                    doc: { blocks },
                    past: pushHistory(state.past, state.doc),
                    future: [],
                    selectedId: current.id,
                    editingId: state.editingId === current.id ? current.id : null,
                    isDirty: true,
                    lastEdit: null,
                }
            }
            const merged = mergeBlocks(current, next)
            if (merged === null) return state
            const blocks = [
                ...state.doc.blocks.slice(0, index),
                merged,
                ...state.doc.blocks.slice(index + 2),
            ]
            return {
                ...state,
                doc: { blocks },
                past: pushHistory(state.past, state.doc),
                future: [],
                ...selectAfterMerge(merged),
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'undo': {
            if (state.past.length === 0) return state
            const previous = state.past[state.past.length - 1]
            const blocks = previous.blocks
            const hasSelected =
                state.selectedId !== null && blocks.some((item) => item.id === state.selectedId)
            return {
                ...state,
                doc: previous,
                past: state.past.slice(0, -1),
                future: [state.doc, ...state.future].slice(0, HISTORY_LIMIT),
                selectedId: hasSelected ? state.selectedId : blocks[0].id,
                editingId: null,
                pendingCaret: null,
                isDirty: true,
                lastEdit: null,
            }
        }
        case 'redo': {
            if (state.future.length === 0) return state
            const nextDoc = state.future[0]
            const blocks = nextDoc.blocks
            const hasSelected =
                state.selectedId !== null && blocks.some((item) => item.id === state.selectedId)
            return {
                ...state,
                doc: nextDoc,
                past: pushHistory(state.past, state.doc),
                future: state.future.slice(1),
                selectedId: hasSelected ? state.selectedId : blocks[0].id,
                editingId: null,
                pendingCaret: null,
                isDirty: true,
                lastEdit: null,
            }
        }
    }
}
