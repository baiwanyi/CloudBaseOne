/**
 * 外向屏闲时轮播管理页：维护轮播配置并从已上传文件库选择图片与视频。
 * 复用约定：页面经 module.ts 的 routes 挂在主应用 /content/display/ads；数据层由 useDisplayAds 提供，文件选择复用 MediaPickerDialog。
 * 关键约束：仅可从已登记文件库选择媒体；播放项顺序即保存顺序；门店为空表示全局配置，门店配置优先于全局。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppAction, AppContent, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { MediaPickerDialog } from '@packages/components/MediaPickerDialog'
import { useDisplayAds } from './hook/useDisplayAds'
import type { DisplayPlaylist, DisplayPlayMode, DisplayTransition } from '../../../../cloudfunctions/display/display.contracts'

interface FormItem {
    readonly fileId: number
    readonly fileName: string
    readonly mimeType: string
    readonly url: string
}

interface FormState {
    readonly playlistId: number | null
    readonly name: string
    readonly storeId: string
    readonly playMode: DisplayPlayMode
    readonly transition: DisplayTransition
    readonly intervalSeconds: string
    readonly isEnabled: boolean
    readonly items: readonly FormItem[]
}

function emptyForm(): FormState {
    return {
        playlistId: null,
        name: '',
        storeId: '',
        playMode: 'ORDER',
        transition: 'FADE',
        intervalSeconds: '8',
        isEnabled: true,
        items: [],
    }
}

function toForm(playlist: DisplayPlaylist | null): FormState {
    if (playlist === null) return emptyForm()
    return {
        playlistId: playlist.id,
        name: playlist.name,
        storeId: playlist.storeId === null ? '' : String(playlist.storeId),
        playMode: playlist.playMode,
        transition: playlist.transition,
        intervalSeconds: String(playlist.intervalSeconds),
        isEnabled: playlist.isEnabled,
        items: playlist.items.map((item) => ({
            fileId: item.fileId,
            fileName: item.fileName,
            mimeType: item.mimeType,
            url: item.url,
        })),
    }
}

function parsePositiveId(value: string): number | null {
    if (value.trim().length === 0) return null
    const parsed = Number(value)
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null
}

export default function DisplayAdsPage(): ReactElement {
    const { playlists, isLoading, error, isSaving, save, remove } = useDisplayAds()
    const [form, setForm] = useState<FormState>(emptyForm)
    const [isDialogOpen, setDialogOpen] = useState(false)
    const [isPickerOpen, setPickerOpen] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)

    const openCreate = (): void => {
        setForm(emptyForm())
        setActionError(null)
        setDialogOpen(true)
    }

    const openEdit = (playlist: DisplayPlaylist): void => {
        setForm(toForm(playlist))
        setActionError(null)
        setDialogOpen(true)
    }

    const handleAddFile = (item: { id: number; title: string; url: string; mimeType: string }): void => {
        if (form.items.some((existing) => existing.fileId === item.id)) {
            setPickerOpen(false)
            return
        }
        setForm({
            ...form,
            items: [...form.items, {
                fileId: item.id,
                fileName: item.title,
                mimeType: item.mimeType,
                url: item.url,
            }],
        })
        setPickerOpen(false)
    }

    const handleMove = (index: number, delta: -1 | 1): void => {
        const next = [...form.items]
        const target = index + delta
        if (target < 0 || target >= next.length) return
        const current = next[index]
        const swapped = next[target]
        if (current === undefined || swapped === undefined) return
        next[index] = swapped
        next[target] = current
        setForm({ ...form, items: next })
    }

    const handleSave = async (): Promise<void> => {
        const interval = Number(form.intervalSeconds)
        if (form.name.trim().length === 0) {
            setActionError('请填写轮播名称')
            return
        }
        if (!Number.isSafeInteger(interval) || interval < 1 || interval > 120) {
            setActionError('切换间隔须为 1 至 120 秒')
            return
        }
        if (form.items.length === 0) {
            setActionError('请至少选择一个已上传的图片或视频')
            return
        }
        setActionError(null)
        try {
            await save({
                playlistId: form.playlistId,
                storeId: parsePositiveId(form.storeId),
                name: form.name.trim(),
                playMode: form.playMode,
                transition: form.transition,
                intervalSeconds: interval,
                isEnabled: form.isEnabled,
                fileIds: form.items.map((item) => item.fileId),
            })
            setDialogOpen(false)
        } catch (saveError) {
            setActionError(saveError instanceof Error ? saveError.message : '保存失败')
        }
    }

    const handleDelete = async (id: number): Promise<void> => {
        setActionError(null)
        try {
            await remove(id)
        } catch (removeError) {
            setActionError(removeError instanceof Error ? removeError.message : '删除失败')
        }
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>外向屏轮播</AppTitle>
                <AppAction>
                    <Button onClick={openCreate}>新建轮播</Button>
                </AppAction>
            </AppHeader>
            <AppContent>
                <p className="mb-4 text-sm text-muted-foreground">
                    配置外向屏无支付请求时轮播的图片与视频；门店留空表示全局配置，门店配置优先。
                </p>
                {(error ?? actionError) !== null && (
                    <p className="mb-4 text-sm text-destructive">{error ?? actionError}</p>
                )}
                {isLoading ? <p className="text-sm text-muted-foreground">加载中...</p> : (
                    <div className="space-y-3">
                        {playlists.map((playlist) => (
                            <div key={playlist.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
                                <div>
                                    <p className="font-medium">
                                        {playlist.name}
                                        <span className="ml-2 text-xs text-muted-foreground">
                                            {playlist.storeId === null ? '全局' : `门店 ${playlist.storeId}`}
                                        </span>
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                        {playlist.playMode === 'RANDOM' ? '随机' : '顺序'} ·
                                        {playlist.transition} · 每 {playlist.intervalSeconds} 秒 ·
                                        {playlist.items.length} 项 · {playlist.isEnabled ? '启用' : '停用'}
                                    </p>
                                </div>
                                <div className="flex gap-2">
                                    <Button variant="outline" size="sm" onClick={() => openEdit(playlist)}>编辑</Button>
                                    <Button variant="destructive" size="sm" disabled={isSaving} onClick={() => void handleDelete(playlist.id)}>
                                        删除
                                    </Button>
                                </div>
                            </div>
                        ))}
                        {playlists.length === 0 && <p className="text-sm text-muted-foreground">暂无轮播配置</p>}
                    </div>
                )}

                <Dialog open={isDialogOpen} onOpenChange={setDialogOpen}>
                    <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
                        <DialogHeader>
                            <DialogTitle>{form.playlistId === null ? '新建轮播' : '编辑轮播'}</DialogTitle>
                        </DialogHeader>
                        <div className="space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <label className="space-y-1 text-sm">
                                    <span>轮播名称</span>
                                    <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                                </label>
                                <label className="space-y-1 text-sm">
                                    <span>门店 ID（留空为全局）</span>
                                    <Input value={form.storeId} onChange={(event) => setForm({ ...form, storeId: event.target.value })} />
                                </label>
                            </div>
                            <div className="grid grid-cols-3 gap-3">
                                <label className="space-y-1 text-sm">
                                    <span>播放顺序</span>
                                    <Select value={form.playMode} onValueChange={(value) => setForm({ ...form, playMode: value as DisplayPlayMode })}>
                                        <SelectTrigger><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="ORDER">按列表顺序</SelectItem>
                                            <SelectItem value="RANDOM">随机播放</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </label>
                                <label className="space-y-1 text-sm">
                                    <span>切换效果</span>
                                    <Select value={form.transition} onValueChange={(value) => setForm({ ...form, transition: value as DisplayTransition })}>
                                        <SelectTrigger><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="FADE">淡入淡出</SelectItem>
                                            <SelectItem value="SLIDE">滑动</SelectItem>
                                            <SelectItem value="NONE">无效果</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </label>
                                <label className="space-y-1 text-sm">
                                    <span>间隔秒数</span>
                                    <Input type="number" min={1} max={120} value={form.intervalSeconds}
                                        onChange={(event) => setForm({ ...form, intervalSeconds: event.target.value })} />
                                </label>
                            </div>
                            <label className="flex items-center gap-2 text-sm">
                                <Checkbox checked={form.isEnabled}
                                    onCheckedChange={(checked) => setForm({ ...form, isEnabled: checked === true })} />
                                <span>启用该轮播</span>
                            </label>
                            <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-sm font-medium">播放项（{form.items.length}）</span>
                                    <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)}>选择文件</Button>
                                </div>
                                {form.items.map((item, index) => (
                                    <div key={item.fileId} className="flex items-center justify-between gap-2 rounded border px-3 py-2 text-sm">
                                        <span className="truncate">{index + 1}. {item.fileName}</span>
                                        <div className="flex shrink-0 gap-1">
                                            <Button variant="ghost" size="sm" onClick={() => handleMove(index, -1)}>上移</Button>
                                            <Button variant="ghost" size="sm" onClick={() => handleMove(index, 1)}>下移</Button>
                                            <Button variant="ghost" size="sm" onClick={() => setForm({ ...form, items: form.items.filter((entry) => entry.fileId !== item.fileId) })}>
                                                移除
                                            </Button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <DialogFooter>
                            <Button variant="outline" onClick={() => setDialogOpen(false)}>取消</Button>
                            <Button disabled={isSaving} onClick={() => void handleSave()}>保存</Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
                <MediaPickerDialog
                    open={isPickerOpen}
                    onOpenChange={setPickerOpen}
                    onSelect={(item) => handleAddFile({
                        id: item.id,
                        title: item.title,
                        url: item.url,
                        mimeType: item.mimeType,
                    })}
                />
            </AppContent>
        </AppPage>
    )
}
