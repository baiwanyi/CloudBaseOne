/**
 * 文件上传队列 Hook：按序消费待上传文件并维护逐项进度状态。
 * 复用约定：上传能力由 useFileUpload 注入，调用方只需传入目标模块与上传函数；本 Hook 不持有弹窗或拖拽状态。
 * 关键约束：队列串行执行避免并发冲击；关闭弹窗时仅在没有等待/上传中任务的情况下清空记录，
 * 进行中任务保留进度状态供重新打开弹窗时继续查看。
 */
'use client'

import { useCallback, useRef, useState } from 'react'
import type { FileModule } from '@packages/contracts'
import type { UseFileUploadResult } from './useFileUpload'

export type UploadStatus = 'waiting' | 'uploading' | 'done' | 'error'

export interface UploadItem {
    id: number
    fileName: string
    status: UploadStatus
    progress: number
    /** 上传成功后登记的文件链接与类型：供条目展示图片缩略，未上传成功时为 null */
    fileUrl: string | null
    mimeType: string | null
}

interface UploadTask {
    id: number
    file: File
    module: FileModule
}

export interface UseFileUploadQueueResult {
    items: UploadItem[]
    hasActiveUpload: boolean
    enqueueFiles: (files: File[]) => void
    clearWhenIdle: () => void
}

export function useFileUploadQueue(
    module: FileModule,
    upload: UseFileUploadResult['upload'],
): UseFileUploadQueueResult {
    const [items, setItems] = useState<UploadItem[]>([])
    const queueRef = useRef<UploadTask[]>([])
    const isPumpingRef = useRef(false)
    const nextIdRef = useRef(1)

    const pumpQueue = useCallback(async (): Promise<void> => {
        if (isPumpingRef.current) return
        isPumpingRef.current = true
        try {
            let task = queueRef.current.shift()
            while (task !== undefined) {
                const currentTask = task
                setItems((previous) =>
                    previous.map((item) =>
                        item.id === currentTask.id ? { ...item, status: 'uploading', progress: 0 } : item,
                    ),
                )
                const record = await upload(currentTask.file, currentTask.module, (percent: number): void => {
                    setItems((previous) =>
                        previous.map((item) => (item.id === currentTask.id ? { ...item, progress: percent } : item)),
                    )
                })
                const status: UploadStatus = record === null ? 'error' : 'done'
                const progress = status === 'done' ? 100 : 0
                setItems((previous) =>
                    previous.map((item) =>
                        item.id === currentTask.id
                            ? {
                                  ...item,
                                  status,
                                  progress,
                                  fileUrl: record?.fileUrl ?? null,
                                  mimeType: record?.mimeType ?? null,
                              }
                            : item,
                    ),
                )
                task = queueRef.current.shift()
            }
        } finally {
            isPumpingRef.current = false
        }
    }, [upload])

    const enqueueFiles = (files: File[]): void => {
        if (files.length === 0) return
        const tasks: UploadTask[] = files.map((file) => {
            const id = nextIdRef.current
            nextIdRef.current += 1
            return { id, file, module }
        })
        setItems((previous) => [
            ...previous,
            ...tasks.map((task) => ({
                id: task.id,
                fileName: task.file.name,
                status: 'waiting' as const,
                progress: 0,
                fileUrl: null,
                mimeType: null,
            })),
        ])
        queueRef.current.push(...tasks)
        void pumpQueue()
    }

    const hasActiveUpload = items.some((item) => item.status === 'waiting' || item.status === 'uploading')
    const clearWhenIdle = (): void => {
        if (queueRef.current.length > 0 || hasActiveUpload) return
        setItems([])
    }

    return { items, hasActiveUpload, enqueueFiles, clearWhenIdle }
}
