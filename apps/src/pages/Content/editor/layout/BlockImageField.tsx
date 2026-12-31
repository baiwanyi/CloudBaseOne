/**
 * 图片块属性字段：编辑图片地址与替代文本，并经宿主选图回填地址。
 * 复用约定：写入统一经 onApplyBlockAttrs 生成部分补丁，选图复用 onRequestImage，
 * 失败提示走公共 toast 与翻译键 common.failed。
 * 关键约束：选图用 ref 防重入，避免连续点击覆盖 useMediaPicker 的 resolver；
 * 仅传 src 补丁不会覆盖已有 alt，alt 变更单独回传。
 */
'use client'

import { IconPhoto } from '@tabler/icons-react'
import { useRef, useState } from 'react'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import { toastError } from '@packages/components/Toast'
import type { EditorTranslate } from '../translate'
import type { EditorBlockAttrsPatch } from '@baiwanyi/mdeditor'
import type { ReactElement } from 'react'

export interface BlockImageValue {
    readonly src: string
    readonly alt: string
}

export interface BlockImageFieldProps {
    readonly image: BlockImageValue
    readonly onApplyBlockAttrs: (patch: EditorBlockAttrsPatch) => void
    readonly onRequestImage: () => Promise<string | null>
    readonly t: EditorTranslate
}

export function BlockImageField({ image, onApplyBlockAttrs, onRequestImage, t }: BlockImageFieldProps): ReactElement {
    const isPickingRef = useRef(false)
    const [isPicking, setIsPicking] = useState(false)

    const handlePickImage = async (): Promise<void> => {
        if (isPickingRef.current) return
        isPickingRef.current = true
        setIsPicking(true)
        try {
            const url = await onRequestImage()
            if (url !== null) {
                onApplyBlockAttrs({ image: { src: url } })
            }
        } catch {
            toastError(t('common.failed'))
        } finally {
            isPickingRef.current = false
            setIsPicking(false)
        }
    }

    return (
        <>
            <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="block-image-url">
                    {t('content.editor.field.url')}
                </label>
                <Input
                    id="block-image-url"
                    value={image.src}
                    onChange={(event) => onApplyBlockAttrs({ image: { src: event.target.value } })}
                    placeholder="https://"
                    spellCheck={false}
                />
                <div>
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={isPicking}
                        isLoading={isPicking}
                        onClick={() => {
                            void handlePickImage()
                        }}
                    >
                        <IconPhoto aria-hidden="true" />
                        {t('content.editor.image.change')}
                    </Button>
                </div>
            </div>
            <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="block-image-alt">
                    {t('content.editor.field.alt')}
                </label>
                <Input
                    id="block-image-alt"
                    value={image.alt}
                    onChange={(event) => onApplyBlockAttrs({ image: { alt: event.target.value } })}
                    placeholder={t('content.editor.field.altPlaceholder')}
                />
            </div>
        </>
    )
}
