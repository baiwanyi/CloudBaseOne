/**
 * 通知模板页：查看通知模板列表并编辑保存模板（标识、标题、渠道、通道模板 ID、内容与启停）。
 * 复用约定：数据与保存由 useNotifyTemplates 提供，渠道与状态标签取自 notify.contracts。
 * 关键约束：模板标识保存后随版本递增；保存需 notify:update 权限。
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
import { useNotifyTemplates } from './hook/useNotifyTemplates'
import type { ReactElement } from 'react'
import { NOTIFY_CHANNEL_LABELS } from '../../../../../cloudfunctions/service/notify.contracts'

export default function TemplatesPage(): ReactElement {
    const { items, isLoading, error, form, updateForm, editTemplate, resetForm, handleSave, isSaving, actionError } =
        useNotifyTemplates()
    const pageMessage = error ?? actionError
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>通知模板</AppTitle>
                <AppDescription>维护订阅消息/站内通知模板，保存后版本递增，记录按模板标识发送</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>{form.templateKey.length > 0 ? `编辑模板：${form.templateKey}` : '新建模板'}</CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <div className="grid gap-2 md:grid-cols-2">
                            <Input
                                placeholder="模板标识（如 order_paid，小写字母/数字/._-）"
                                value={form.templateKey}
                                onChange={(event) => updateForm({ templateKey: event.target.value })}
                            />
                            <Input
                                placeholder="模板标题"
                                value={form.title}
                                onChange={(event) => updateForm({ title: event.target.value })}
                            />
                            <Select
                                value={form.channel}
                                onValueChange={(next) => {
                                    if (next === 'SUBSCRIBE' || next === 'IN_APP') updateForm({ channel: next })
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="SUBSCRIBE">{NOTIFY_CHANNEL_LABELS.SUBSCRIBE}</SelectItem>
                                    <SelectItem value="IN_APP">{NOTIFY_CHANNEL_LABELS.IN_APP}</SelectItem>
                                </SelectContent>
                            </Select>
                            <Input
                                placeholder="第三方模板 ID（可选）"
                                value={form.providerTemplateId}
                                onChange={(event) => updateForm({ providerTemplateId: event.target.value })}
                            />
                        </div>
                        <Input
                            placeholder="模板内容（可选）"
                            value={form.content}
                            onChange={(event) => updateForm({ content: event.target.value })}
                        />
                        <div className="flex flex-wrap items-center gap-3">
                            <label className="flex items-center gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    checked={form.enabled}
                                    onChange={(event) => updateForm({ enabled: event.target.checked })}
                                />
                                启用
                            </label>
                            <Button disabled={isSaving} onClick={handleSave}>
                                保存模板
                            </Button>
                            <Button variant="outline" onClick={resetForm}>
                                重置
                            </Button>
                        </div>
                    </CardContent>
                </Card>
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无通知模板</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>模板标识</TableHead>
                                <TableHead>标题</TableHead>
                                <TableHead>渠道</TableHead>
                                <TableHead>第三方模板</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>版本</TableHead>
                                <TableHead>操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="font-mono text-xs">{item.templateKey}</TableCell>
                                    <TableCell>{item.title}</TableCell>
                                    <TableCell>{NOTIFY_CHANNEL_LABELS[item.channel] ?? item.channel}</TableCell>
                                    <TableCell className="text-xs">{item.providerTemplateId ?? '-'}</TableCell>
                                    <TableCell>
                                        <Badge variant={item.enabled ? 'secondary' : 'destructive'}>
                                            {item.enabled ? '启用' : '停用'}
                                        </Badge>
                                    </TableCell>
                                    <TableCell>{item.version}</TableCell>
                                    <TableCell>
                                        <Button variant="outline" size="sm" onClick={() => editTemplate(item)}>
                                            编辑
                                        </Button>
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
