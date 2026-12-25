/**
 * 库存信息卡片：展示当前 SKU 库存、所属商品与同商品 SKU 列表，并提供入库/调整入口。
 * 复用约定：查询结果与回调由 StockPage 注入，切换 SKU 经 onSelectSku 回传。
 * 关键约束：无请求逻辑；低于预警阈值以 destructive 徽标提示。
 */
'use client'

import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import type { ProductStockLookupResult } from '../../../product.contracts'
import type { ReactElement } from 'react'
import { LOW_STOCK_THRESHOLD } from '../Stock.types'

export interface StockInfoCardProps {
    result: ProductStockLookupResult
    onOpenAdjust: () => void
    onSelectSku: (skuId: number) => void
}

export const StockInfoCard = ({ result, onOpenAdjust, onSelectSku }: StockInfoCardProps): ReactElement => {
    const { skuStock, spu, matchedSku } = result
    const isLowStock = skuStock.stock < LOW_STOCK_THRESHOLD

    return (
        <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>{spu === null ? 'SKU 库存' : spu.title}</CardTitle>
                <Button onClick={onOpenAdjust}>入库 / 调整库存</Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    <span>SKU ID：{skuStock.id}</span>
                    <span>
                        规格：{skuStock.specName}
                        {skuStock.specName.length > 0 ? ' / ' : ''}
                        {skuStock.specValue}
                    </span>
                    <span>编码：{skuStock.code ?? '-'}</span>
                    <span className="flex items-center gap-2">
                        当前库存：
                        <Badge variant={isLowStock ? 'destructive' : 'default'}>{skuStock.stock}</Badge>
                        {isLowStock && (
                            <span className="text-xs text-destructive">低于预警阈值 {LOW_STOCK_THRESHOLD}</span>
                        )}
                    </span>
                </div>
                {spu !== null && spu.skus.length > 0 && (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>同商品 SKU</TableHead>
                                <TableHead>编码</TableHead>
                                <TableHead>价格</TableHead>
                                <TableHead>库存</TableHead>
                                <TableHead className="w-24">操作</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {spu.skus.map((sku) => (
                                <TableRow
                                    key={sku.id}
                                    className={sku.id === matchedSku?.id ? 'bg-muted/50' : undefined}
                                >
                                    <TableCell>
                                        {sku.specName} {sku.specValue}
                                    </TableCell>
                                    <TableCell className="font-mono text-xs">{sku.code ?? '-'}</TableCell>
                                    <TableCell>¥{sku.price}</TableCell>
                                    <TableCell>{sku.stock}</TableCell>
                                    <TableCell>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={sku.id === skuStock.id}
                                            onClick={() => onSelectSku(sku.id)}
                                        >
                                            {sku.id === skuStock.id ? '当前' : '查看'}
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </CardContent>
        </Card>
    )
}
