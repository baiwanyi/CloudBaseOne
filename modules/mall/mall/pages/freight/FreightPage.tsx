/**
 * 运费与地址配置页：维护商城运费模板（固定/按地区、免运费门槛、默认模板），并按顾客查询与管理收货地址。
 * 复用约定：数据与操作由 useMallFreight 与 useMallAddresses 提供；开关、选择与输入复用 shadcn 组件。
 * 关键约束：写权限按会话权限键判定（模板需 product:update，地址需 member:update）；金额以元输入、提交为整数分。
 */
'use client'

import { useMemo, type ReactElement } from 'react'
import { getPermissionKeys } from '@apps/cloudbase/session'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Switch } from '@components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { PermissionCode } from '@packages/contracts'
import { useMallAddresses } from './hook/useMallAddresses'
import { describeFreightRule, useMallFreight } from './hook/useMallFreight'

export default function FreightPage(): ReactElement {
    const freight = useMallFreight()
    const addresses = useMallAddresses()
    const permissionKeys = useMemo(() => getPermissionKeys(), [])
    const canEditTemplate = permissionKeys.includes(PermissionCode.PRODUCT_UPDATE)
    const canEditAddress = permissionKeys.includes(PermissionCode.MEMBER_UPDATE)

    const handleRefresh = (): void => {
        freight.refresh()
        addresses.refresh()
    }

    const handleKindChange = (next: string | null): void => {
        if (next === 'FIXED' || next === 'REGION') freight.updateForm({ kind: next })
    }

    const pageError = freight.error ?? addresses.error

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>运费与地址</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={handleRefresh}>
                        刷新
                    </Button>
                </AppAction>
                <AppDescription>维护商城运费模板与顾客收货地址；无权限的会话仅可查看</AppDescription>
            </AppHeader>
            {pageError !== null && <AppMessage title={pageError} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between gap-2">
                        <CardTitle>运费模板</CardTitle>
                        {canEditTemplate && !freight.isFormOpen && <Button onClick={freight.openCreate}>新建模板</Button>}
                    </CardHeader>
                    <CardContent className="space-y-4">
                        {freight.isFormOpen && (
                            <div className="space-y-3 rounded-md border p-3">
                                <div className="grid gap-3 md:grid-cols-3">
                                    <label className="text-sm">
                                        模板名称
                                        <Input
                                            className="mt-1"
                                            value={freight.form.name}
                                            onChange={(event) => freight.updateForm({ name: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm">
                                        计价方式
                                        <Select value={freight.form.kind} onValueChange={handleKindChange}>
                                            <SelectTrigger className="mt-1">
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="FIXED">固定运费</SelectItem>
                                                <SelectItem value="REGION">按地区</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </label>
                                    <label className="text-sm">
                                        基础运费（元）
                                        <Input
                                            className="mt-1"
                                            inputMode="decimal"
                                            value={freight.form.baseFeeYuan}
                                            onChange={(event) => freight.updateForm({ baseFeeYuan: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm">
                                        免运费门槛（元，选填）
                                        <Input
                                            className="mt-1"
                                            inputMode="decimal"
                                            value={freight.form.freeThresholdYuan}
                                            onChange={(event) =>
                                                freight.updateForm({ freeThresholdYuan: event.target.value })
                                            }
                                        />
                                    </label>
                                    {freight.form.kind === 'REGION' && (
                                        <label className="text-sm md:col-span-3">
                                            地区（逗号分隔，最多 100 个）
                                            <Input
                                                className="mt-1"
                                                value={freight.form.regionsText}
                                                onChange={(event) =>
                                                    freight.updateForm({ regionsText: event.target.value })
                                                }
                                            />
                                        </label>
                                    )}
                                    <label className="flex items-center gap-2 text-sm">
                                        <Switch
                                            checked={freight.form.isDefault}
                                            onCheckedChange={(checked: boolean) =>
                                                freight.updateForm({ isDefault: checked })
                                            }
                                        />
                                        设为默认模板
                                    </label>
                                    <label className="flex items-center gap-2 text-sm">
                                        <Switch
                                            checked={freight.form.enabled}
                                            onCheckedChange={(checked: boolean) =>
                                                freight.updateForm({ enabled: checked })
                                            }
                                        />
                                        启用
                                    </label>
                                </div>
                                {freight.formError !== null && (
                                    <p className="text-sm text-destructive">{freight.formError}</p>
                                )}
                                <div className="flex gap-2">
                                    <Button disabled={freight.isSaving} onClick={() => void freight.handleSave()}>
                                        {freight.isSaving ? '保存中...' : '保存'}
                                    </Button>
                                    <Button variant="outline" disabled={freight.isSaving} onClick={freight.closeForm}>
                                        取消
                                    </Button>
                                </div>
                            </div>
                        )}
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>名称</TableHead>
                                    <TableHead>规则</TableHead>
                                    <TableHead>默认</TableHead>
                                    <TableHead>状态</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {freight.templates.length === 0 && (
                                    <TableRow>
                                        <TableCell colSpan={5} className="text-center text-muted-foreground">
                                            暂无运费模板
                                        </TableCell>
                                    </TableRow>
                                )}
                                {freight.templates.map((template) => (
                                    <TableRow key={template.id}>
                                        <TableCell>{template.name}</TableCell>
                                        <TableCell className="text-xs">{describeFreightRule(template.rule)}</TableCell>
                                        <TableCell>
                                            {template.isDefault ? <Badge>默认</Badge> : <span className="text-xs">-</span>}
                                        </TableCell>
                                        <TableCell>
                                            <Badge variant={template.status === 1 ? 'default' : 'secondary'}>
                                                {template.status === 1 ? '启用' : '停用'}
                                            </Badge>
                                        </TableCell>
                                        <TableCell>
                                            <div className="flex gap-2">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={!canEditTemplate || freight.isSaving}
                                                    onClick={() => freight.openEdit(template)}
                                                >
                                                    编辑
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    disabled={!canEditTemplate || freight.isSaving || template.isDefault}
                                                    onClick={() => void freight.handleSetDefault(template)}
                                                >
                                                    设为默认
                                                </Button>
                                            </div>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </CardContent>
                </Card>

                <Card>
                    <CardHeader>
                        <CardTitle>顾客收货地址</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <Input
                                className="w-48"
                                placeholder="顾客 ID"
                                inputMode="numeric"
                                value={addresses.customerIdInput}
                                onChange={(event) => addresses.setCustomerIdInput(event.target.value)}
                            />
                            <Button variant="outline" onClick={addresses.handleQuery}>
                                查询地址
                            </Button>
                            {addresses.queriedCustomerId !== null && canEditAddress && !addresses.isFormOpen && (
                                <Button onClick={addresses.openCreate}>新增地址</Button>
                            )}
                        </div>
                        {addresses.isFormOpen && (
                            <div className="space-y-3 rounded-md border p-3">
                                <div className="grid gap-3 md:grid-cols-2">
                                    <label className="text-sm">
                                        收货人
                                        <Input
                                            className="mt-1"
                                            value={addresses.form.receiver}
                                            onChange={(event) =>
                                                addresses.updateForm({ receiver: event.target.value })
                                            }
                                        />
                                    </label>
                                    <label className="text-sm">
                                        手机号
                                        <Input
                                            className="mt-1"
                                            value={addresses.form.phone}
                                            onChange={(event) => addresses.updateForm({ phone: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm">
                                        地区（选填）
                                        <Input
                                            className="mt-1"
                                            value={addresses.form.region}
                                            onChange={(event) => addresses.updateForm({ region: event.target.value })}
                                        />
                                    </label>
                                    <label className="text-sm">
                                        详细地址
                                        <Input
                                            className="mt-1"
                                            value={addresses.form.detail}
                                            onChange={(event) => addresses.updateForm({ detail: event.target.value })}
                                        />
                                    </label>
                                    <label className="flex items-center gap-2 text-sm">
                                        <Switch
                                            checked={addresses.form.isDefault}
                                            onCheckedChange={(checked: boolean) =>
                                                addresses.updateForm({ isDefault: checked })
                                            }
                                        />
                                        设为默认地址
                                    </label>
                                </div>
                                {addresses.formError !== null && (
                                    <p className="text-sm text-destructive">{addresses.formError}</p>
                                )}
                                <div className="flex gap-2">
                                    <Button disabled={addresses.isSaving} onClick={() => void addresses.handleSave()}>
                                        {addresses.isSaving ? '保存中...' : '保存'}
                                    </Button>
                                    <Button
                                        variant="outline"
                                        disabled={addresses.isSaving}
                                        onClick={addresses.closeForm}
                                    >
                                        取消
                                    </Button>
                                </div>
                            </div>
                        )}
                        {addresses.queriedCustomerId !== null && (
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead>收货人</TableHead>
                                        <TableHead>手机号</TableHead>
                                        <TableHead>地区</TableHead>
                                        <TableHead>详细地址</TableHead>
                                        <TableHead>默认</TableHead>
                                        <TableHead>操作</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {addresses.isLoading && (
                                        <TableRow>
                                            <TableCell
                                                colSpan={6}
                                                className="text-center text-muted-foreground"
                                            >
                                                加载中…
                                            </TableCell>
                                        </TableRow>
                                    )}
                                    {!addresses.isLoading && addresses.addresses.length === 0 && (
                                        <TableRow>
                                            <TableCell
                                                colSpan={6}
                                                className="text-center text-muted-foreground"
                                            >
                                                该顾客暂无收货地址
                                            </TableCell>
                                        </TableRow>
                                    )}
                                    {!addresses.isLoading &&
                                        addresses.addresses.map((item) => (
                                            <TableRow key={item.id}>
                                                <TableCell>{item.receiver}</TableCell>
                                                <TableCell className="text-xs">{item.phone}</TableCell>
                                                <TableCell className="text-xs">{item.region.length > 0 ? item.region : '-'}</TableCell>
                                                <TableCell className="max-w-56 truncate text-xs">{item.detail}</TableCell>
                                                <TableCell>
                                                    {item.isDefault ? (
                                                        <Badge>默认</Badge>
                                                    ) : (
                                                        <span className="text-xs">-</span>
                                                    )}
                                                </TableCell>
                                                <TableCell>
                                                    <div className="flex gap-2">
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            disabled={!canEditAddress || addresses.isSaving}
                                                            onClick={() => addresses.openEdit(item)}
                                                        >
                                                            编辑
                                                        </Button>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            disabled={!canEditAddress || addresses.isSaving}
                                                            onClick={() => void addresses.handleDelete(item)}
                                                        >
                                                            删除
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
            </AppContent>
        </AppPage>
    )
}
