/**
 * 系统配置管理页：以会话鉴权方式查看、新增、编辑、启停与删除配置项。
 * 复用约定：数据经 useOptionsAdmin 管理，页面壳由 AppPage 提供；secret 值留空保持原密文。
 * 关键约束：仅展示脱敏 DTO，不触碰管理密钥；所有写操作经后端会话鉴权与权限码校验。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppPage } from '@apps/layouts/AppPage'
import type { OptionDto } from '@apps/services'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { Textarea } from '@components/ui/textarea'
import { useOptionsAdmin } from './hook/useOptionsAdmin'

interface EditorState {
    readonly key: string
    readonly value: string
    readonly version: number
    readonly isSecret: boolean
}

export default function OptionsPage(): ReactElement {
    const { groups, isLoading, error, refresh, create, update, remove, toggle } = useOptionsAdmin()
    const { t } = useTranslation()
    const [editing, setEditing] = useState<EditorState | null>(null)
    const [isCreating, setIsCreating] = useState(false)
    const [deletingKey, setDeletingKey] = useState<string | null>(null)
    const [formKey, setFormKey] = useState('')
    const [formValue, setFormValue] = useState('')
    const [actionError, setActionError] = useState<string | null>(null)

    const rows: OptionDto[] = Object.values(groups).flatMap((items) => items)

    const openCreate = (): void => {
        setFormKey('')
        setFormValue('')
        setActionError(null)
        setIsCreating(true)
    }

    const openEdit = (item: OptionDto): void => {
        setFormKey(item.key)
        setFormValue('')
        setActionError(null)
        setEditing({ key: item.key, value: '', version: item.version, isSecret: item.isEncrypted })
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        setActionError(null)
        const result = editing
            ? await update(editing.key, formValue, editing.version)
            : await create(formKey, formValue)
        if (!result.ok) {
            setActionError(result.error)
            return
        }
        setIsCreating(false)
        setEditing(null)
        refresh()
    }

    const handleToggle = async (item: OptionDto): Promise<void> => {
        setActionError(null)
        const result = await toggle(item.key, item.version)
        if (!result.ok) setActionError(result.error)
        else refresh()
    }

    const handleDelete = async (): Promise<void> => {
        if (deletingKey === null) return
        setActionError(null)
        const result = await remove(deletingKey)
        if (!result.ok) setActionError(result.error)
        else refresh()
        setDeletingKey(null)
    }

    const isEditorOpen = isCreating || editing !== null

    return (
        <AppPage title={t('options.title')} description={t('options.description')}>
            {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
            {actionError && <p className="mb-4 text-sm text-destructive">{actionError}</p>}
            <div className="mb-4 flex justify-end">
                <Button onClick={openCreate}>{t('common.create')}</Button>
            </div>
            <Card>
                <CardHeader>
                    <CardTitle>{t('options.title')}</CardTitle>
                </CardHeader>
                <CardContent>
                    {isLoading ? (
                        <div className="space-y-2">
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                            <Skeleton className="h-8 w-full" />
                        </div>
                    ) : (
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>{t('options.label.key')}</TableHead>
                                    <TableHead>{t('options.label.valueType')}</TableHead>
                                    <TableHead>{t('common.status')}</TableHead>
                                    <TableHead>{t('common.operation')}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.map((item) => (
                                    <TableRow key={item.key}>
                                        <TableCell className="font-mono text-sm">{item.key}</TableCell>
                                        <TableCell>{item.valueType}</TableCell>
                                        <TableCell>{item.status === 1 ? t('common.enabled') : t('common.disabled')}</TableCell>
                                        <TableCell>
                                            <div className="flex gap-2">
                                                <Button variant="outline" size="sm" onClick={() => openEdit(item)}>
                                                    {t('common.edit')}
                                                </Button>
                                                <Button variant="outline" size="sm" onClick={() => void handleToggle(item)}>
                                                    {item.status === 1 ? t('common.disabled') : t('common.enabled')}
                                                </Button>
                                                <Button variant="destructive" size="sm" onClick={() => setDeletingKey(item.key)}>
                                                    {t('common.delete')}
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </CardContent>
            </Card>

            <Dialog open={isEditorOpen} onOpenChange={(open) => {
                if (!open) {
                    setIsCreating(false)
                    setEditing(null)
                }
            }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>{editing ? t('common.edit') : t('common.create')}</DialogTitle>
                    </DialogHeader>
                    <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">{t('options.label.key')}</span>
                            <Input
                                value={formKey}
                                onChange={(event) => setFormKey(event.target.value)}
                                disabled={editing !== null}
                                required
                            />
                        </div>
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">
                                {editing?.isSecret ? t('options.secretHint') : t('options.label.value')}
                            </span>
                            <Textarea
                                value={formValue}
                                onChange={(event) => setFormValue(event.target.value)}
                                required={editing?.isSecret !== true}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => {
                                setIsCreating(false)
                                setEditing(null)
                            }}>
                                {t('common.cancel')}
                            </Button>
                            <Button type="submit">{t('common.save')}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>

            <AlertDialog open={deletingKey !== null} onOpenChange={(open) => {
                if (!open) setDeletingKey(null)
            }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                        <AlertDialogDescription>{t('options.deleteConfirm')}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void handleDelete()}>{t('common.confirm')}</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </AppPage>
    )
}
