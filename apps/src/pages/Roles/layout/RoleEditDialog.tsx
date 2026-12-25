/**
 * 角色新增与编辑弹窗：维护角色编码、名称与描述。
 * 复用约定：表单控件取 @components/ui，提交由父级 Hook 发起，文案经 useTranslation 读取。
 * 关键约束：角色编码一经创建不可修改，且仅允许小写字母、数字、下划线与连字符。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import type { RoleCreateInput, RoleItem, RoleUpdateInput } from '@packages/contracts'

const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u

interface RoleEditDialogProps {
    open: boolean
    editing: RoleItem | null
    isSubmitting: boolean
    onCreate: (input: RoleCreateInput) => void
    onUpdate: (input: RoleUpdateInput) => void
    onClose: () => void
}

export function RoleEditDialog({
    open,
    editing,
    isSubmitting,
    onCreate,
    onUpdate,
    onClose,
}: RoleEditDialogProps): ReactElement {
    const { t } = useTranslation()
    const [key, setKey] = useState(editing?.key ?? '')
    const [name, setName] = useState(editing?.name ?? '')
    const [description, setDescription] = useState(editing?.description ?? '')

    const isKeyValid = editing !== null || (key.length > 0 && ROLE_KEY_PATTERN.test(key))
    const canSubmit = isKeyValid && name.trim().length > 0 && !isSubmitting

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (!canSubmit) return
        if (editing === null) {
            onCreate({ key, name: name.trim(), description: description.trim() })
        } else {
            onUpdate({ key: editing.key, name: name.trim(), description: description.trim() })
        }
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{editing === null ? t('roles.createTitle') : t('roles.editTitle')}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('roles.label.key')}</span>
                        <Input
                            value={key}
                            disabled={editing !== null}
                            maxLength={64}
                            placeholder="operator"
                            onChange={(event) => setKey(event.target.value)}
                        />
                        {!isKeyValid && <span className="text-xs text-destructive">{t('roles.keyHint')}</span>}
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('roles.label.name')}</span>
                        <Input value={name} maxLength={128} onChange={(event) => setName(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">{t('roles.label.description')}</span>
                        <Input value={description} maxLength={256} onChange={(event) => setDescription(event.target.value)} />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={!canSubmit}>
                            {t('common.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
