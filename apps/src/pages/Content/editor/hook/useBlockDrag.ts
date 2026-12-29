/**
 * 块拖拽排序 Hook：基于 Pointer Events 在画布内计算落点，不引入第三方拖拽库。
 * 复用约定：画布块节点以 data-block-id 标记，调用方传入容器引用与移动回调；落点按块矩形中线判定。
 * 关键约束：仅响应主键；落点变化才更新状态；pointerup/pointercancel 必须移除监听并清理状态。
 */
'use client'

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react'
import type { BlockDropTarget } from '../model/types'

export interface DragState {
    readonly blockId: string
    readonly target: BlockDropTarget | null
}

export interface UseBlockDragOptions {
    canvasRef: RefObject<HTMLElement | null>
    onMove: (blockId: string, beforeId: string | null) => void
}

export interface UseBlockDragResult {
    dragState: DragState | null
    startDrag: (event: ReactPointerEvent<HTMLElement>, blockId: string) => void
}

interface DragSession {
    blockId: string
    target: BlockDropTarget | null
}

const resolveDropTarget = (area: HTMLElement, blockId: string, clientY: number): BlockDropTarget | null => {
    const nodes = Array.from(area.querySelectorAll<HTMLElement>('[data-block-id]'))
    let previousId: string | null = null
    for (const node of nodes) {
        const id = node.dataset.blockId
        if (id === undefined || id === blockId) continue
        const rect = node.getBoundingClientRect()
        if (clientY < rect.top + rect.height / 2) {
            return { blockId: id, placement: 'before' }
        }
        previousId = id
    }
    if (previousId === null) return null
    return { blockId: previousId, placement: 'after' }
}

const resolveAfterId = (area: HTMLElement, targetBlockId: string): string | null => {
    const ids = Array.from(area.querySelectorAll<HTMLElement>('[data-block-id]')).map(
        (node) => node.dataset.blockId ?? '',
    )
    const index = ids.indexOf(targetBlockId)
    if (index === -1) return null
    const next = ids[index + 1]
    return next === undefined || next.length === 0 ? null : next
}

const isSameTarget = (left: BlockDropTarget | null, right: BlockDropTarget | null): boolean => {
    if (left === null || right === null) return left === right
    return left.blockId === right.blockId && left.placement === right.placement
}

export const useBlockDrag = ({ canvasRef, onMove }: UseBlockDragOptions): UseBlockDragResult => {
    const [dragState, setDragState] = useState<DragState | null>(null)
    const sessionRef = useRef<DragSession | null>(null)
    const onMoveRef = useRef(onMove)

    useEffect(() => {
        onMoveRef.current = onMove
    }, [onMove])

    const startDrag = useCallback(
        (event: ReactPointerEvent<HTMLElement>, blockId: string): void => {
            if (event.button !== 0) return
            const area = canvasRef.current
            if (area === null) return
            event.preventDefault()
            const session: DragSession = { blockId, target: null }
            sessionRef.current = session
            setDragState({ blockId, target: null })
            const handleMove = (moveEvent: PointerEvent): void => {
                if (sessionRef.current !== session) return
                const nextTarget = resolveDropTarget(area, blockId, moveEvent.clientY)
                if (isSameTarget(session.target, nextTarget)) return
                session.target = nextTarget
                setDragState({ blockId, target: nextTarget })
            }
            const finish = (): void => {
                window.removeEventListener('pointermove', handleMove)
                window.removeEventListener('pointerup', finish)
                window.removeEventListener('pointercancel', finish)
                if (sessionRef.current === session) sessionRef.current = null
                setDragState(null)
                const target = session.target
                if (target === null) return
                const beforeId =
                    target.placement === 'before' ? target.blockId : resolveAfterId(area, target.blockId)
                onMoveRef.current(blockId, beforeId)
            }
            window.addEventListener('pointermove', handleMove)
            window.addEventListener('pointerup', finish)
            window.addEventListener('pointercancel', finish)
        },
        [canvasRef],
    )

    return { dragState, startDrag }
}
