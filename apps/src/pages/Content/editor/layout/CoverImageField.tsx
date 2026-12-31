/**
 * 封面缩略图字段：空态展示 16:9 虚线选择卡，已选态展示 16:9 预览卡并支持更换与移除。
 * 复用约定：选图复用调用方传入的 onRequestImage，图片加载失败回落到占位图标，失败提示走公共 toast；
 * 移除后通过焦点标记把焦点交回选择卡，保证键盘操作连续。
 * 关键约束：选图用 ref 防重入，避免连续点击覆盖 useMediaPicker 的 resolver；
 * 重新选图或移除时清空失效地址标记，否则同一失效 URL 重新选入后无法重试加载。
 */
'use client'

import { IconPhoto, IconTrash } from '@tabler/icons-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Button } from '@packages/components/Button'
import { toastError } from '@packages/components/Toast'
import type { EditorTranslate } from '../translate'
import type { ReactElement } from 'react'

export interface CoverImageFieldProps {
    readonly value: string
    readonly onChange: (value: string) => void
    readonly onRequestImage: () => Promise<string | null>
    readonly t: EditorTranslate
}

export function CoverImageField({ value, onChange, onRequestImage, t }: CoverImageFieldProps): ReactElement {
    const hintId = useId()
    const selectButtonRef = useRef<HTMLButtonElement>(null)
    const shouldFocusSelectRef = useRef(false)
    const isPickingRef = useRef(false)
    const [isPicking, setIsPicking] = useState(false)
    const [brokenUrl, setBrokenUrl] = useState<string | null>(null)
    const isImageBroken = brokenUrl === value

    useEffect(() => {
        if (value !== '' || !shouldFocusSelectRef.current) return
        shouldFocusSelectRef.current = false
        selectButtonRef.current?.focus()
    }, [value])

    const handlePick = async (): Promise<void> => {
        if (isPickingRef.current) return
        isPickingRef.current = true
        setIsPicking(true)
        try {
            const url = await onRequestImage()
            if (url !== null) {
                // 重新选入同一地址时要重新尝试加载，先清掉旧的失效标记
                setBrokenUrl(null)
                onChange(url)
            }
        } catch {
            toastError(t('common.failed'))
        } finally {
            isPickingRef.current = false
            setIsPicking(false)
        }
    }

    const handleRemove = (): void => {
        shouldFocusSelectRef.current = true
        setBrokenUrl(null)
        onChange('')
    }

    if (value === '') {
        return (
            <button
                ref={selectButtonRef}
                type="button"
                disabled={isPicking}
                aria-label={t('content.editor.thumbnail.select')}
                aria-describedby={hintId}
                className="flex aspect-video w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-secondary/40 px-4 text-center transition-colors outline-none hover:border-ring hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                <IconPhoto className="size-6 text-muted-foreground" aria-hidden="true" />
                <span className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground shadow-xs">
                    {isPicking ? t('content.editor.thumbnail.picking') : t('content.editor.thumbnail.select')}
                </span>
                <span id={hintId} className="text-xs text-muted-foreground">
                    {t('content.editor.thumbnail.hint')}
                </span>
            </button>
        )
    }

    return (
        <div className="relative overflow-hidden rounded-lg border border-border bg-secondary focus-within:ring-3 focus-within:ring-ring/50">
            <button
                type="button"
                disabled={isPicking}
                aria-label={t('content.editor.thumbnail.change')}
                className="flex aspect-video w-full cursor-pointer items-center justify-center outline-none disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                {isImageBroken ? (
                    <IconPhoto className="size-6 text-muted-foreground" aria-hidden="true" />
                ) : (
                    <img
                        src={value}
                        alt=""
                        className="size-full object-cover"
                        loading="lazy"
                        onError={() => setBrokenUrl(value)}
                    />
                )}
            </button>
            <Button
                variant="destructive"
                size="icon"
                aria-label={t('content.editor.thumbnail.remove')}
                className="absolute right-2 top-2 opacity-50"
                disabled={isPicking}
                onClick={handleRemove}
            >
                <IconTrash className="size-4" aria-hidden="true" />
            </Button>
        </div>
    )
}
