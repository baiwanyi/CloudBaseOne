/**
 * 打印记录页：记录面单打印（尺寸白名单）并按运单号分页查看打印记录。
 * 复用约定：数据与操作由 usePrintRecords 提供，分页复用 PaginationBar。
 * 关键约束：记录写入需 logistics:update 权限；页面只展示服务端返回的记录字段。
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
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { PRINT_SIZE_OPTIONS, usePrintRecords } from './hook/usePrintRecords'
import type { ReactElement } from 'react'

export default function PrintRecordsPage(): ReactElement {
    const {
        items,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        waybillFilter,
        setWaybillFilter,
        form,
        updateForm,
        handleSave,
        isSaving,
        actionError,
        clearActionError,
    } = usePrintRecords()
    const pageMessage = error ?? actionError
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>打印记录</AppTitle>
                <AppDescription>记录面单打印尺寸与模板并查询打印审计记录</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>记录面单打印</CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-col gap-3">
                        <div className="grid gap-2 md:grid-cols-3">
                            <Input
                                placeholder="运单号"
                                value={form.waybillNo}
                                onChange={(event) => updateForm({ waybillNo: event.target.value })}
                            />
                            <Select
                                value={form.printSize}
                                onValueChange={(next) => {
                                    if (next === '76x130' || next === '100x150' || next === 'A4') {
                                        updateForm({ printSize: next })
                                    }
                                }}
                            >
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {PRINT_SIZE_OPTIONS.map((size) => (
                                        <SelectItem key={size} value={size}>
                                            {size}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Input
                                placeholder="打印模板（可选）"
                                value={form.printTemplate}
                                onChange={(event) => updateForm({ printTemplate: event.target.value })}
                            />
                        </div>
                        <Button
                            disabled={isSaving}
                            onClick={() => {
                                clearActionError()
                                handleSave()
                            }}
                        >
                            写入打印记录
                        </Button>
                    </CardContent>
                </Card>
                <Input
                    className="max-w-56"
                    placeholder="按运单号筛选..."
                    value={waybillFilter}
                    onChange={(event) => setWaybillFilter(event.target.value)}
                />
                {isLoading ? (
                    <Skeleton className="h-24 w-full" />
                ) : items.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">暂无打印记录</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>运单号</TableHead>
                                <TableHead>尺寸</TableHead>
                                <TableHead>模板</TableHead>
                                <TableHead>状态</TableHead>
                                <TableHead>操作人</TableHead>
                                <TableHead>批次</TableHead>
                                <TableHead>打印时间</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id}>
                                    <TableCell className="font-mono text-xs">{item.waybillNo}</TableCell>
                                    <TableCell>{item.printSize}</TableCell>
                                    <TableCell className="text-xs">{item.printTemplate.length > 0 ? item.printTemplate : '-'}</TableCell>
                                    <TableCell>
                                        <Badge variant={item.status === 'SUCCESS' ? 'secondary' : 'destructive'}>
                                            {item.status === 'SUCCESS' ? '成功' : '失败'}
                                        </Badge>
                                    </TableCell>
                                    <TableCell className="text-xs">{item.operatorId ?? '-'}</TableCell>
                                    <TableCell className="text-xs">{item.batchId ?? '-'}</TableCell>
                                    <TableCell className="whitespace-nowrap text-xs">{item.printedAt}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
            </AppContent>
        </AppPage>
    )
}
