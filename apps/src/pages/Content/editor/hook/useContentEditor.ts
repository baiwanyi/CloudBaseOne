/**
 * 内容编辑器接入 Hook：为内容编辑页装配 mdeditor 宿主、配置与状态订阅。
 * 复用约定：宿主基于 @baiwanyi/mdeditor/adapters/browser 的 createLocalHost，图片选择复用 useMediaPicker；
 * 正文回写只更新内存 Markdown，保存交给调用方传入的提交函数并经 handle.getMarkdown 取全文。
 * 关键约束：宿主初始快照版本必须 >= 1；copyDocument 仅供句柄读取全文，不声明为能力；
 * 加载完成前拒绝保存以免空正文覆盖既有内容；Ctrl/Cmd+S 经 beforeSave 交给页面保存并取消内置落盘。
 */
'use client'

import { createLocalHost } from '@baiwanyi/mdeditor/adapters/browser'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useMediaPicker } from '@apps/hooks'
import type {
    EditorActiveBlock,
    EditorBlockAttrsPatch,
    EditorCapability,
    EditorEvents,
    EditorHooks,
    EditorHost,
    EditorPickedImage,
    MarkdownEditorHandle,
    MarkdownEditorOptions,
    ToolbarOptions,
} from '@baiwanyi/mdeditor'
import type { ReactElement, RefObject } from 'react'
import '@baiwanyi/mdeditor/styles.css'

/** 云侧不提供的宿主能力：批注、AI 对话、上传、源码模式与外部链接全部关闭，仅保留选图 */
const DISABLED_CAPABILITIES: Partial<Record<EditorCapability, boolean>> = {
    annotations: false,
    aiQuery: false,
    chatContext: false,
    copyDocument: false,
    sendToCodeBuddy: false,
    upload: false,
    openText: false,
    openLink: false,
    openLocalMarkdown: false,
}

/** 工具条只保留与正文排版相关的项：去掉 AI、批注与划线色板，文档动作为空数组时不渲染菜单 */
const EDITOR_TOOLBAR: ToolbarOptions = {
    selection: ['blockType', 'inlineFormat', 'copy', 'more'],
    blockMenu: ['convert', 'duplicate', 'copyText', 'delete'],
    documentActions: [],
}

export interface UseContentEditorInput {
    readonly initialContent: string
    readonly initialPath: string
    readonly placeholder: string
    readonly onSubmit: (content: string) => void
}

export interface UseContentEditorResult {
    readonly handleRef: RefObject<MarkdownEditorHandle | null>
    readonly options: MarkdownEditorOptions
    readonly isDirty: boolean
    readonly isLoaded: boolean
    readonly isReady: boolean
    readonly activeBlock: EditorActiveBlock | null
    readonly applyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly flush: () => Promise<boolean>
    readonly save: () => Promise<boolean>
    readonly requestImage: () => Promise<string | null>
    readonly dialog: ReactElement
    readonly handleReady: () => void
}

export const useContentEditor = (input: UseContentEditorInput): UseContentEditorResult => {
    const { initialContent, initialPath, placeholder, onSubmit } = input
    const { requestImage, dialog } = useMediaPicker()
    const submitRef = useRef(onSubmit)
    const handleRef = useRef<MarkdownEditorHandle | null>(null)
    const isLoadedRef = useRef(false)
    const [isDirty, setIsDirty] = useState(false)
    const [isLoaded, setIsLoaded] = useState(false)
    const [isReady, setIsReady] = useState(false)
    const [activeBlock, setActiveBlock] = useState<EditorActiveBlock | null>(null)

    useEffect(() => {
        submitRef.current = onSubmit
    }, [onSubmit])

    const host = useMemo<EditorHost>(() => {
        const local = createLocalHost({
            load: () => Promise.resolve({ content: initialContent, version: 1 }),
            save: () => Promise.resolve(),
        })
        return {
            ...local,
            capabilities: ['pickImage'],
            copyDocument: () => Promise.resolve({ text: local.getMarkdown() }),
            pickImage: async (): Promise<EditorPickedImage | null> => {
                const url = await requestImage()
                return url === null ? null : { src: url, alt: '' }
            },
        }
    }, [initialContent, requestImage])

    const events = useMemo<EditorEvents>(
        () => ({
            load: (): void => {
                isLoadedRef.current = true
                setIsLoaded(true)
            },
            change: (): void => {
                setIsDirty(true)
            },
            blockChange: ({ block }): void => {
                setActiveBlock(block)
            },
        }),
        [],
    )

    const save = useCallback(async (): Promise<boolean> => {
        const handle = handleRef.current
        if (!isLoadedRef.current || handle === null) {
            return false
        }
        const markdown = await handle.getMarkdown()
        submitRef.current(markdown)
        return true
    }, [])

    const saveRef = useRef(save)
    useEffect(() => {
        saveRef.current = save
    }, [save])

    const hooks = useMemo<EditorHooks>(
        () => ({
            beforeSave: async (): Promise<boolean> => {
                // 保存流程交给页面：先取全文并提交，再返回 false 取消内置 host.save 落盘与硬编码提示
                await saveRef.current()
                return false
            },
        }),
        [],
    )

    const options = useMemo<MarkdownEditorOptions>(
        () => ({
            host,
            path: initialPath,
            theme: 'auto',
            capabilities: DISABLED_CAPABILITIES,
            toolbar: EDITOR_TOOLBAR,
            events,
            hooks,
            placeholder,
            className: 'min-h-0 min-w-0 flex-1',
        }),
        [events, hooks, host, initialPath, placeholder],
    )

    const applyBlockAttrs = useCallback((patch: EditorBlockAttrsPatch): void => {
        handleRef.current?.setActiveBlockAttrs(patch)
    }, [])

    const flush = useCallback(async (): Promise<boolean> => (await handleRef.current?.flush()) ?? false, [])

    const handleReady = useCallback((): void => {
        setIsReady(true)
    }, [])

    return {
        handleRef,
        options,
        isDirty,
        isLoaded,
        isReady,
        activeBlock,
        applyBlockAttrs,
        flush,
        save,
        requestImage,
        dialog,
        handleReady,
    }
}
