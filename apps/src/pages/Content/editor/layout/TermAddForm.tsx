/**
 * 分类/标签新增表单：弹层内联展开的名称输入、校验错误与提交/取消操作。
 * 复用约定：提交委托调用方传入的 onCreate，成功后经 onClose 关闭并随卸载清空本地状态；
 * 错误文案与校验提示经 EditorTranslate 注入。
 * 关键约束：提交用 ref 防重入，避免 Enter 与按钮重复触发创建；
 * Escape 只取消表单，是否同时关闭弹层由父级决定。
 */
'use client'

import { useId, useRef, useState } from 'react'
import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import type { EditorTranslate } from '../translate'
import type { ReactElement, SubmitEvent } from 'react'

export interface TermAddFormProps {
    readonly label: string
    readonly t: EditorTranslate
    readonly onCreate: (name: string) => Promise<void>
    readonly onClose: () => void
}

export function TermAddForm({ label, t, onCreate, onClose }: TermAddFormProps): ReactElement {
    const inputId = useId()
    const [name, setName] = useState('')
    const [error, setError] = useState<string | null>(null)
    const [isSubmitting, setIsSubmitting] = useState(false)
    const isSubmittingRef = useRef(false)

    const handleSubmit = async (event: SubmitEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        if (isSubmittingRef.current) return
        const trimmedName = name.trim()
        if (trimmedName === '') {
            setError(t('content.editor.taxonomy.nameRequired'))
            return
        }
        isSubmittingRef.current = true
        setError(null)
        setIsSubmitting(true)
        let isSucceeded = false
        try {
            await onCreate(trimmedName)
            isSucceeded = true
        } catch (submitError) {
            setError(submitError instanceof Error ? submitError.message : t('common.failed'))
        } finally {
            isSubmittingRef.current = false
            setIsSubmitting(false)
        }
        if (isSucceeded) {
            onClose()
        }
    }

    return (
        <form
            onSubmit={(event) => {
                void handleSubmit(event)
            }}
            className="flex flex-col gap-1.5 rounded-md border border-border bg-secondary/30 p-2"
        >
            <label className="text-xs font-medium text-muted-foreground" htmlFor={inputId}>
                {label}
            </label>
            <Input
                id={inputId}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('content.editor.taxonomy.createPlaceholder')}
                maxLength={100}
                disabled={isSubmitting}
                autoFocus
                onKeyDown={(event) => {
                    if (event.key === 'Escape') onClose()
                }}
            />
            {error !== null && <p className="text-xs text-destructive">{error}</p>}
            <div className="flex items-center gap-1.5">
                <Button type="submit" size="sm" isLoading={isSubmitting}>
                    {t('common.create')}
                </Button>
                <Button type="button" variant="ghost" size="sm" disabled={isSubmitting} onClick={onClose}>
                    {t('common.cancel')}
                </Button>
            </div>
        </form>
    )
}
