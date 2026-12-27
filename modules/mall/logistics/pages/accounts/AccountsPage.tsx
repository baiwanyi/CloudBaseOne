/**
 * 物流账号页：绑定物流账号（凭证仅提交不展示）并查看脱敏账号列表与启用状态。
 * 复用约定：数据与操作由 useLogisticsAccounts 提供，服务商标签取自 logistics.contracts。
 * 关键约束：凭证输入框不保留已保存值；停用账号需 logistics:update 权限。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { useLogisticsAccounts } from './hook/useLogisticsAccounts'
import type { ReactElement } from 'react'
import { LOGISTICS_PROVIDER_LABELS } from '../../../../../cloudfunctions/logistics/logistics.contracts'

export default function AccountsPage(): ReactElement {
    const { items, isLoading, error, form, updateForm, handleSave, handleUnbind, isSaving, actionError } =
        useLogisticsAccounts()
    const pageMessage = error ?? actionError
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>物流账号</AppTitle>
                <AppDescription>绑定微信物流助手或即时配送账号，凭证仅加密存储且不回显</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>绑定/更新账号</CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <div className="grid gap-2 md:grid-cols-2">
                            <Select
                                value={form.provider}
                                onValueChange={(next) => {
                                    if (next === 'WECHAT_EXPRESS' || next === 'WECHAT_FLASH') {
                                        updateForm({ provider: next })
                                    }
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="WECHAT_EXPRESS">
                                        {LOGISTICS_PROVIDER_LABELS.WECHAT_EXPRESS}
                                    </SelectItem>
                                    <SelectItem value="WECHAT_FLASH">{LOGISTICS_PROVIDER_LABELS.WECHAT_FLASH}</SelectItem>
                                </SelectContent>
                            </Select>
                            <Input
                                placeholder="快递公司编码（可选，如 SF）"
                                value={form.courierCode}
                                onChange={(event) => updateForm({ courierCode: event.target.value })}
                            />
                            <Input
                                placeholder="物流账号"
                                value={form.accountNo}
                                onChange={(event) => updateForm({ accountNo: event.target.value })}
                            />
                            <Input
                                placeholder="物流凭证（仅提交，不回显）"
                                value={form.credential}
                                onChange={(event) => updateForm({ credential: event.target.value })}
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            <Button disabled={isSaving} onClick={handleSave}>
                                保存账号
                            </Button>
                        </div>
                    </CardContent>
                </Card>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无物流账号</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>服务商</TableHead>
                                <TableHead>快递编码</TableHead>
                                <TableHead>账号</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>更新时间</TableHead>
                                <TableHead>操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell>{LOGISTICS_PROVIDER_LABELS[item.provider] ?? item.provider}</TableCell>
                                    <TableCell>{item.courierCode.length > 0 ? item.courierCode : '-'}</TableCell>
                                    <TableCell className="font-mono text-xs">{item.accountNoMasked}</TableCell>
                                    <TableCell>
                                        <Badge variant={item.status === 1 ? 'secondary' : 'destructive'}>
                                            {item.status === 1 ? '启用' : '停用'}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.updatedAt}</TableCell>
                                    <TableCell>
                                        {item.status === 1 && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                disabled={isSaving}
                                                onClick={() => handleUnbind(item.id)}
                                            >
                                                停用
                                            </Button>
                                        )}
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </AppContent>
        </AppPage>
    )
}
