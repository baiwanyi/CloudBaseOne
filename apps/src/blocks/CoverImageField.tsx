/**
 * 封面缩略图字段：空态用 @components/ui/empty 的 Empty 组件族组合选择卡，已选态展示预览卡并支持更换与移除，
 * 卡片按传入显示尺寸等比缩放，预览复用 @packages/components/Image（加载失败自动回落占位图）。
 * 复用约定：选图复用调用方传入的 onRequestImage，显示尺寸经 size 注入，文案经 t 注入，失败提示走公共 toast；
 * 空态提示文案按 size 动态生成建议尺寸与最简比例。
 * 关键约束：选图用 ref 防重入，避免连续点击覆盖 useMediaPicker 的 resolver。
 */
'use client'

import { IconPhoto, IconTrash } from '@tabler/icons-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@components/ui/empty'
import { Button } from '@packages/components/Button'
import { Image } from '@packages/components/Image'
import { toastError } from '@packages/components/Toast'
import type { ThumbnailSizeValue } from '@packages/contracts'
import type { CSSProperties, ReactElement } from 'react'

/** 两数最大公约数：用于把显示宽高约分为最简比例 */
function gcd(a: number, b: number): number {
    return b === 0 ? a : gcd(b, a % b)
}

export interface CoverImageFieldProps {
    readonly value: string
    readonly onChange: (value: string) => void
    readonly onRequestImage: () => Promise<string | null>
    readonly size: ThumbnailSizeValue
    readonly t: (key: string, params?: Record<string, string | number>) => string
}

export function CoverImageField({ value, onChange, onRequestImage, size, t }: CoverImageFieldProps): ReactElement {
    const hintId = useId()
    const selectButtonRef = useRef<HTMLButtonElement>(null)
    const shouldFocusSelectRef = useRef(false)
    const isPickingRef = useRef(false)
    const [isPicking, setIsPicking] = useState(false)
    const frameStyle: CSSProperties = {
        aspectRatio: `${size.width} / ${size.height}`,
        maxWidth: `${size.width}px`,
    }
    const divisor = gcd(size.width, size.height)
    const ratio = `${size.width / divisor}:${size.height / divisor}`
    const hint = t('content.editor.thumbnail.hint', { width: size.width, height: size.height, ratio })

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
                style={frameStyle}
                className="flex w-full cursor-pointer flex-col items-center justify-center self-center rounded-lg bg-secondary/40 text-center outline-none transition-colors hover:bg-secondary focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                <Empty className="size-full gap-2 border p-4">
                    <EmptyHeader>
                        <EmptyMedia variant="icon">
                            <IconPhoto />
                        </EmptyMedia>
                        <EmptyTitle className="text-foreground">
                            {isPicking ? t('content.editor.thumbnail.picking') : t('content.editor.thumbnail.select')}
                        </EmptyTitle>
                        <EmptyDescription id={hintId}>{hint}</EmptyDescription>
                    </EmptyHeader>
                </Empty>
            </button>
        )
    }

    return (
        <div
            style={frameStyle}
            className="relative w-full self-center overflow-hidden rounded-lg border border-border bg-secondary focus-within:ring-3 focus-within:ring-ring/50"
        >
            <button
                type="button"
                disabled={isPicking}
                aria-label={t('content.editor.thumbnail.change')}
                className="size-full cursor-pointer outline-none disabled:pointer-events-none disabled:opacity-60"
                onClick={() => {
                    void handlePick()
                }}
            >
                <Image src={value} alt="" aspect="auto" />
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
