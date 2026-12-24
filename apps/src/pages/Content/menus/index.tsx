/**
 * 菜单管理页：维护数据库中后台侧边栏菜单项、分组标题、排序与权限码。
 * 复用约定：数据经 useMenuAdmin 管理，页面壳由 AppPage 提供，交互控件取自 shadcn。
 * 关键约束：菜单路径以 / 开头；写操作要求 content:update 权限，修改后同步失效公开菜单缓存。
 */
'use client'

import { useState, type FormEvent, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@components/ui/alert-dialog'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { MenuItem, MenuUpsertInput } from '@packages/contracts'
import { useMenuAdmin } from '../hook/useMenuAdmin'

interface MenuFormState {
    id: number | null
    title: string
    path: string
    permission: string
    icon: string
    groupKey: string
    groupTitle: string
    groupOrder: number
    order: number
}

const EMPTY_FORM: MenuFormState = {
    id: null,
    title: '',
    path: '',
    permission: '',
    icon: '',
    groupKey: '',
    groupTitle: '',
    groupOrder: 0,
    order: 0,
}

export default function MenuPage(): ReactElement {
    const { t } = useTranslation()
    const { items, isLoading, error, refresh, upsert, remove } = useMenuAdmin()
    const [form, setForm] = useState<MenuFormState | null>(null)
    const [deletingId, setDeletingId] = useState<number | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)

    const openCreate = (): void => {
        setActionError(null)
        setForm({ ...EMPTY_FORM })
    }

    const openEdit = (item: MenuItem): void => {
        setActionError(null)
        setForm({
            id: item.id,
            title: item.title,
            path: item.path,
            permission: item.permission,
            icon: item.icon,
            groupKey: item.groupKey,
            groupTitle: item.groupTitle,
            groupOrder: item.groupOrder,
            order: item.order,
        })
    }

    const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
        event.preventDefault()
        if (form === null) return
        setActionError(null)
        const input: MenuUpsertInput = {
            ...(form.id === null ? {} : { id: form.id }),
            title: form.title,
            path: form.path,
            permission: form.permission,
            icon: form.icon,
            groupKey: form.groupKey,
            groupTitle: form.groupTitle,
            groupOrder: form.groupOrder,
            order: form.order,
        }
        const result = await upsert(input)
        if (!result.ok) {
            setActionError(result.error)
            return
        }
        setForm(null)
        refresh()
    }

    const handleDelete = async (): Promise<void> => {
        if (deletingId === null) return
        setActionError(null)
        const result = await remove(deletingId)
        if (!result.ok) setActionError(result.error)
        else refresh()
        setDeletingId(null)
    }

    const update = <TKey extends keyof MenuFormState>(key: TKey, value: MenuFormState[TKey]): void => {
        setForm((previous) => previous === null ? previous : { ...previous, [key]: value })
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('menu.title')}</AppTitle>
                <AppDescription>{t('menu.description')}</AppDescription>
            </AppHeader>
            <AppContent>
                {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
                {actionError && <p className="mb-4 text-sm text-destructive">{actionError}</p>}
                <div className="mb-4 flex justify-end">
                    <Button onClick={openCreate}>{t('common.create')}</Button>
                </div>
                <Card>
                    <CardHeader><CardTitle>{t('menu.title')}</CardTitle></CardHeader>
                    <CardContent>
                        {isLoading ? (
                            <div className="space-y-2">
                                <Skeleton className="h-8 w-full" />
                                <Skeleton className="h-8 w-full" />
                            </div>
                        ) : (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>{t('menu.label.title')}</TableHead>
                                        <TableHead>{t('menu.label.path')}</TableHead>
                                        <TableHead>{t('menu.label.group')}</TableHead>
                                        <TableHead>{t('menu.label.order')}</TableHead>
                                        <TableHead>{t('common.operation')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {items.map((item) => (
                                        <TableRow key={item.id}>
                                            <TableCell>{item.title}</TableCell>
                                            <TableCell className="font-mono text-sm">{item.path}</TableCell>
                                            <TableCell>{item.groupTitle}</TableCell>
                                            <TableCell>{item.groupOrder} / {item.order}</TableCell>
                                            <TableCell>
                                                <div className="flex gap-2">
                                                    <Button variant="outline" size="sm" onClick={() => openEdit(item)}>{t('common.edit')}</Button>
                                                    <Button variant="destructive" size="sm" onClick={() => setDeletingId(item.id)}>{t('common.delete')}</Button>
                                                </div>
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                        )}
                    </CardContent>
                </Card>

                <Dialog open={form !== null} onOpenChange={(open) => { if (!open) setForm(null) }}>
                    <DialogContent>
                        <DialogHeader><DialogTitle>{form?.id === null ? t('common.create') : t('common.edit')}</DialogTitle></DialogHeader>
                        <form className="grid grid-cols-2 gap-4" onSubmit={(event) => void handleSubmit(event)}>
                            <Input value={form?.title ?? ''} onChange={(event) => update('title', event.target.value)} placeholder={t('menu.label.title')} required />
                            <Input value={form?.path ?? ''} onChange={(event) => update('path', event.target.value)} placeholder={t('menu.label.path')} required />
                            <Input value={form?.groupKey ?? ''} onChange={(event) => update('groupKey', event.target.value)} placeholder={t('menu.label.groupKey')} required />
                            <Input value={form?.groupTitle ?? ''} onChange={(event) => update('groupTitle', event.target.value)} placeholder={t('menu.label.group')} required />
                            <Input value={form?.permission ?? ''} onChange={(event) => update('permission', event.target.value)} placeholder={t('menu.label.permission')} />
                            <Input value={form?.icon ?? ''} onChange={(event) => update('icon', event.target.value)} placeholder={t('menu.label.icon')} />
                            <Input type="number" value={form?.groupOrder ?? 0} onChange={(event) => update('groupOrder', Number(event.target.value))} placeholder={t('menu.label.groupOrder')} />
                            <Input type="number" value={form?.order ?? 0} onChange={(event) => update('order', Number(event.target.value))} placeholder={t('menu.label.order')} />
                            <div className="col-span-2 flex justify-end gap-2">
                                <Button type="button" variant="outline" onClick={() => setForm(null)}>{t('common.cancel')}</Button>
                                <Button type="submit">{t('common.save')}</Button>
                            </div>
                        </form>
                    </DialogContent>
                </Dialog>

                <AlertDialog open={deletingId !== null} onOpenChange={(open) => { if (!open) setDeletingId(null) }}>
                    <AlertDialogContent>
                        <AlertDialogHeader>
                            <AlertDialogTitle>{t('common.delete')}</AlertDialogTitle>
                            <AlertDialogDescription>{t('menu.deleteConfirm')}</AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => void handleDelete()}>{t('common.confirm')}</AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </AppContent>
        </AppPage>
    )
}
