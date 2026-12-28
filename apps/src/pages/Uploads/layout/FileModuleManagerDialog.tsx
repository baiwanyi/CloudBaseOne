/**
 * 文件模块目录管理弹窗：查看运行时模块目录、编辑标签/排序/大小上限/策略、启停、删除并同步模块声明。
 * 复用约定：数据与写操作由 FilesPage 注入的 useFileModuleAdmin 提供，表单校验在本组件完成，写操作经管理端点执行。
 * 关键约束：仅展示管理端字段，不编辑 MIME 与扩展名白名单之外的安全上限；有文件引用的模块停用或删除由服务端 409 拒绝。
 */
'use client'

import { useState, type ReactElement, type SubmitEvent } from 'react'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import type {
    FileModuleAdminItem,
    FileModuleDefinition,
    FileModulePolicy,
    FileModuleUpsertInput,
} from '@packages/contracts'

export interface FileModuleManagerDialogProps {
    open: boolean
    items: readonly FileModuleAdminItem[]
    declaredModules: readonly FileModuleDefinition[]
    isLoading: boolean
    error: string | null
    actionError: string | null
    isSubmitting: boolean
    onUpsert: (input: FileModuleUpsertInput) => void
    onDelete: (key: string) => void
    onSync: (modules: readonly FileModuleDefinition[]) => void
    onClose: () => void
}

interface ModuleFormState {
    key: string
    label: string
    order: string
    maxBytes: string
    allowedMimes: string
    allowedExtensions: string
    status: '0' | '1'
    version: number | null
}

const EMPTY_FORM: ModuleFormState = {
    key: '',
    label: '',
    order: '0',
    maxBytes: '',
    allowedMimes: '',
    allowedExtensions: '',
    status: '1',
    version: null,
}

function formFromItem(item: FileModuleAdminItem): ModuleFormState {
    return {
        key: item.key,
        label: item.label,
        order: String(item.order),
        maxBytes: item.maxBytes === null || item.maxBytes === undefined ? '' : String(item.maxBytes),
        allowedMimes: (item.policy?.allowedMimes ?? []).join(','),
        allowedExtensions: (item.policy?.allowedExtensions ?? []).join(','),
        status: item.status === 1 ? '1' : '0',
        version: item.version,
    }
}

function splitList(value: string): string[] {
    return [
        ...new Set(
            value
                .split(',')
                .map((entry) => entry.trim())
                .filter((entry) => entry.length > 0),
        ),
    ]
}

function policySummary(policy: FileModulePolicy | undefined): string {
    const parts: string[] = []
    if (policy?.allowedMimes !== undefined && policy.allowedMimes.length > 0) {
        parts.push(`MIME：${policy.allowedMimes.join('、')}`)
    }
    if (policy?.allowedExtensions !== undefined && policy.allowedExtensions.length > 0) {
        parts.push(`扩展名：${policy.allowedExtensions.join('、')}`)
    }
    return parts.length === 0 ? '跟随全局策略' : parts.join('；')
}

function buildUpsertInput(form: ModuleFormState): FileModuleUpsertInput | string {
    const key = form.key.trim()
    const label = form.label.trim()
    if (!/^[a-z][a-z0-9_]{0,31}$/u.test(key)) return '模块键须以小写字母开头，仅含小写字母、数字与下划线，最长 32 位'
    if (label.length === 0) return '模块名称不能为空'
    const order = Number(form.order)
    if (!Number.isInteger(order) || order < 0) return '排序须为非负整数'
    const maxBytesRaw = form.maxBytes.trim()
    const maxBytes = maxBytesRaw.length === 0 ? null : Number(maxBytesRaw)
    if (maxBytes !== null && (!Number.isInteger(maxBytes) || maxBytes <= 0)) return '大小上限须为正整数（字节）'
    const allowedMimes = splitList(form.allowedMimes)
    const allowedExtensions = splitList(form.allowedExtensions)
    const policy: FileModulePolicy = {
        ...(allowedMimes.length > 0 ? { allowedMimes } : {}),
        ...(allowedExtensions.length > 0 ? { allowedExtensions } : {}),
    }
    return {
        key,
        label,
        order,
        maxBytes,
        ...(Object.keys(policy).length > 0 ? { policy } : {}),
        status: form.status === '1' ? 1 : 0,
        ...(form.version === null ? {} : { version: form.version }),
    }
}

export const FileModuleManagerDialog = ({
    open,
    items,
    declaredModules,
    isLoading,
    error,
    actionError,
    isSubmitting,
    onUpsert,
    onDelete,
    onSync,
    onClose,
}: FileModuleManagerDialogProps): ReactElement => {
    const [form, setForm] = useState<ModuleFormState>(EMPTY_FORM)
    const [formError, setFormError] = useState<string | null>(null)

    const updateForm = (patch: Partial<ModuleFormState>): void => {
        setFormError(null)
        setForm((previous) => ({ ...previous, ...patch }))
    }

    const handleEdit = (item: FileModuleAdminItem): void => {
        setFormError(null)
        setForm(formFromItem(item))
    }

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        const input = buildUpsertInput(form)
        if (typeof input === 'string') {
            setFormError(input)
            return
        }
        setFormError(null)
        onUpsert(input)
    }

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="max-w-3xl">
                <DialogHeader>
                    <DialogTitle>模块目录管理</DialogTitle>
                    <DialogDescription>
                        运行时目录由服务端权威校验；模块策略仅可在全局上传白名单与上限内收紧。
                    </DialogDescription>
                </DialogHeader>
                {(error !== null || actionError !== null || formError !== null) && (
                    <p className="text-sm text-destructive">{formError ?? actionError ?? error}</p>
                )}
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={() => setForm(EMPTY_FORM)}>
                            新增模块
                        </Button>
                        {declaredModules.length > 0 && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={isSubmitting}
                                onClick={() => onSync(declaredModules)}
                            >
                                同步模块声明（{declaredModules.length}）
                            </Button>
                        )}
                        {declaredModules.length > 0 && (
                            <span className="text-xs text-muted-foreground">同步仅写入缺失项，不覆盖已存在配置</span>
                        )}
                    </div>
                    <form className="flex flex-col gap-2 rounded-md border p-3" onSubmit={handleSubmit}>
                        <div className="grid gap-2 md:grid-cols-2">
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                模块键
                                <Input
                                    value={form.key}
                                    disabled={form.version !== null}
                                    placeholder="如 product、avatar"
                                    onChange={(event) => updateForm({ key: event.target.value })}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                模块名称
                                <Input
                                    value={form.label}
                                    placeholder="如 商品、头像"
                                    onChange={(event) => updateForm({ label: event.target.value })}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                排序（越小越靠前）
                                <Input
                                    type="number"
                                    value={form.order}
                                    onChange={(event) => updateForm({ order: event.target.value })}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                大小上限（字节，留空跟随全局）
                                <Input
                                    type="number"
                                    value={form.maxBytes}
                                    onChange={(event) => updateForm({ maxBytes: event.target.value })}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                允许 MIME（逗号分隔，留空跟随全局）
                                <Input
                                    value={form.allowedMimes}
                                    placeholder="image/jpeg,image/png"
                                    onChange={(event) => updateForm({ allowedMimes: event.target.value })}
                                />
                            </label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                                允许扩展名（逗号分隔，留空跟随全局）
                                <Input
                                    value={form.allowedExtensions}
                                    placeholder="jpg,png"
                                    onChange={(event) => updateForm({ allowedExtensions: event.target.value })}
                                />
                            </label>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">状态</span>
                            <Select
                                items={[
                                    { value: '1', label: '启用' },
                                    { value: '0', label: '停用' },
                                ]}
                                value={form.status}
                                onValueChange={(next) => {
                                    if (next === '0' || next === '1') updateForm({ status: next })
                                }}
                            >
                                <SelectTrigger className="w-28">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="1">启用</SelectItem>
                                    <SelectItem value="0">停用</SelectItem>
                                </SelectContent>
                            </Select>
                            <Button type="submit" size="sm" disabled={isSubmitting}>
                                {form.version === null ? '新增或更新' : '保存修改'}
                            </Button>
                        </div>
                    </form>
                    <div className="flex max-h-64 flex-col gap-2 overflow-y-auto">
                        {isLoading ? (
                            <p className="text-sm text-muted-foreground">加载中...</p>
                        ) : items.length === 0 ? (
                            <p className="text-sm text-muted-foreground">暂无模块目录</p>
                        ) : (
                            items.map((item) => (
                                <div
                                    key={item.key}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                                >
                                    <div className="flex min-w-0 flex-col">
                                        <span className="font-medium">
                                            {item.label}
                                            <span className="ml-2 font-mono text-xs text-muted-foreground">
                                                {item.key}
                                            </span>
                                            {item.status === 0 && (
                                                <Badge variant="secondary" className="ml-2">
                                                    已停用
                                                </Badge>
                                            )}
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            排序 {item.order} · 大小上限{' '}
                                            {item.maxBytes === null || item.maxBytes === undefined
                                                ? '全局'
                                                : `${item.maxBytes} 字节`}{' '}
                                            · {policySummary(item.policy)} · 来源 {item.source}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={isSubmitting}
                                            onClick={() => handleEdit(item)}
                                        >
                                            编辑
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={isSubmitting}
                                            onClick={() =>
                                                onUpsert({
                                                    key: item.key,
                                                    label: item.label,
                                                    order: item.order,
                                                    maxBytes: item.maxBytes === undefined ? null : item.maxBytes,
                                                    ...(item.policy === undefined ? {} : { policy: item.policy }),
                                                    status: item.status === 1 ? 0 : 1,
                                                    version: item.version,
                                                })
                                            }
                                        >
                                            {item.status === 1 ? '停用' : '启用'}
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={isSubmitting}
                                            onClick={() => onDelete(item.key)}
                                        >
                                            删除
                                        </Button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </div>
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>
                        关闭
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
