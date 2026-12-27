/**
 * 打印管理页：展示打印设备与模板版本，并提供补打与商城订单打印数据生成。
 * 复用约定：服务端数据经 terminalService 与 TanStack Query 管理。
 * 关键约束：设备密钥不展示在管理页；补打写独立审计记录。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { terminalService } from '../../services/terminal.service'

export default function PrintPage(): ReactElement {
    const queryClient = useQueryClient()
    const [taskId, setTaskId] = useState('')
    const [mallOrderId, setMallOrderId] = useState('')
    const printersQuery = useQuery({ queryKey: ['terminal', 'printers'], queryFn: () => terminalService.printers() })
    const templatesQuery = useQuery({ queryKey: ['terminal', 'templates'], queryFn: () => terminalService.templates() })
    const reprintMutation = useMutation({
        mutationFn: (id: number) => terminalService.reprint(id),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['terminal'] })
        },
    })
    const mallDataMutation = useMutation({
        mutationFn: (orderId: number) => terminalService.mallOrderData({ orderId }),
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: ['terminal'] })
        },
    })
    const errorMessage = [
        printersQuery.error,
        templatesQuery.error,
        reprintMutation.error,
        mallDataMutation.error,
    ].find((error) => error instanceof Error)

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>打印设备与模板</AppTitle>
                <AppDescription>管理 TCP 9100 小票与 BLE 杯贴设备、模板版本及补打审计</AppDescription>
            </AppHeader>
            {errorMessage !== undefined && (
                <AppMessage title={errorMessage instanceof Error ? errorMessage.message : ''} variant="destructive" />
            )}
            <AppContent>
                <div className="flex flex-col gap-6">
                    <div className="flex flex-wrap gap-2 rounded-lg border p-3">
                        <Input className="w-36" type="number" placeholder="补打任务 ID" value={taskId} onChange={(e) => setTaskId(e.target.value)} />
                        <Button
                            variant="outline"
                            disabled={taskId.trim() === '' || reprintMutation.isPending}
                            onClick={() => reprintMutation.mutate(Number(taskId))}
                        >
                            补打
                        </Button>
                        <Input className="w-36" type="number" placeholder="商城订单 ID" value={mallOrderId} onChange={(e) => setMallOrderId(e.target.value)} />
                        <Button
                            variant="outline"
                            disabled={mallOrderId.trim() === '' || mallDataMutation.isPending}
                            onClick={() => mallDataMutation.mutate(Number(mallOrderId))}
                        >
                            生成商城凭证任务
                        </Button>
                    </div>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">打印设备</h2>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead className="w-16">ID</TableHead>
                                    <TableHead>门店</TableHead>
                                    <TableHead>名称</TableHead>
                                    <TableHead>协议</TableHead>
                                    <TableHead>状态</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(printersQuery.data?.items ?? []).map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell>{row.id}</TableCell>
                                        <TableCell>{row.storeId}</TableCell>
                                        <TableCell>{row.name}</TableCell>
                                        <TableCell>{row.protocol}</TableCell>
                                        <TableCell>{row.status === 1 ? '启用' : '停用'}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </section>
                    <section className="flex flex-col gap-2">
                        <h2 className="text-sm font-semibold">打印模板</h2>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>编码</TableHead>
                                    <TableHead>名称</TableHead>
                                    <TableHead>类型</TableHead>
                                    <TableHead>版本</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {(templatesQuery.data?.items ?? []).map((row) => (
                                    <TableRow key={row.id}>
                                        <TableCell className="font-mono text-xs">{row.code}</TableCell>
                                        <TableCell>{row.name}</TableCell>
                                        <TableCell>{row.printType}</TableCell>
                                        <TableCell>v{row.version}</TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </section>
                </div>
            </AppContent>
        </AppPage>
    )
}
