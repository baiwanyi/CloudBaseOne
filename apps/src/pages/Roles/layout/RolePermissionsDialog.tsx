/**
 * 角色权限分配弹窗：按模块分组展示权限字典并原子覆盖角色权限码。
 * 复用约定：权限来源由父级 Hook 提供，勾选状态随打开的角色重置，提交走 assignPermissions。
 * 关键约束：admin 角色权限恒等于权限字典全量，界面禁用提交；权限码由服务端校验存在性。
 */
'use client'

import { useMemo, useState, type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import type { PermissionItem, RoleItem, RolePermissionsInput } from '@packages/contracts'

interface PermissionGroup {
    readonly module: string
    readonly items: readonly PermissionItem[]
}

interface RolePermissionsDialogProps {
    open: boolean
    role: RoleItem | null
    permissions: readonly PermissionItem[]
    isSubmitting: boolean
    onAssign: (input: RolePermissionsInput) => void
    onClose: () => void
}

export function RolePermissionsDialog({
    open,
    role,
    permissions,
    isSubmitting,
    onAssign,
    onClose,
}: RolePermissionsDialogProps): ReactElement {
    const { t } = useTranslation()
    const [selected, setSelected] = useState<string[]>(role?.permissions ?? [])
    const isBuiltinAdmin = role?.key === 'admin'

    const groups = useMemo<PermissionGroup[]>(() => {
        const map = new Map<string, PermissionItem[]>()
        for (const item of permissions) {
            const bucket = map.get(item.module) ?? []
            bucket.push(item)
            map.set(item.module, bucket)
        }
        return Array.from(map.entries())
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([module, items]) => ({ module, items }))
    }, [permissions])

    const handleToggle = (key: string): void => {
        setSelected((previous) =>
            previous.includes(key) ? previous.filter((item) => item !== key) : [...previous, key],
        )
    }

    const handleSubmit = (): void => {
        if (role === null || isBuiltinAdmin === true) return
        onAssign({ roleKey: role.key, permissionKeys: selected })
    }

    return (
        <Dialog
            open={open && role !== null}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent className="max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{t('roles.assignTitle')} · {role?.name ?? ''}</DialogTitle>
                </DialogHeader>
                {isBuiltinAdmin === true ? (
                    <p className="text-sm text-muted-foreground">{t('roles.builtinProtected')}</p>
                ) : (
                    <div className="flex flex-col gap-4">
                        <p className="text-xs text-muted-foreground">{t('roles.permissionHint')}</p>
                        {groups.map((group) => (
                            <div key={group.module} className="flex flex-col gap-2">
                                <span className="text-sm font-medium">{group.module}</span>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    {group.items.map((item) => (
                                        <label key={item.key} className="flex items-center gap-2 text-sm">
                                            <Checkbox
                                                checked={selected.includes(item.key)}
                                                onCheckedChange={() => handleToggle(item.key)}
                                            />
                                            <span>{item.name || item.key}</span>
                                            <span className="font-mono text-xs text-muted-foreground">{item.key}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                <DialogFooter>
                    <Button type="button" variant="outline" onClick={onClose}>
                        {t('common.cancel')}
                    </Button>
                    <Button type="button" disabled={isSubmitting || isBuiltinAdmin === true} onClick={handleSubmit}>
                        {t('common.save')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}
