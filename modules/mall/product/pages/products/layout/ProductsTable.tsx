/**
 * 商品列表表格：展示标题、编码、分类、品牌、价格、库存与状态，承载筛选与行内操作。
 * 复用约定：数据与回调由 ProductsPage 注入，删除经二次确认按钮触发；分页条由页面单独渲染。
 * 关键约束：无请求与业务状态；写操作进行中禁用行内按钮；筛选下拉选项来自分类与启用品牌。
 */
'use client'

import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Skeleton } from '@components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { DeleteConfirmButton } from '@packages/blocks/DeleteConfirmButton'
import { formatCentsToYuan } from '@packages/fn/amount'
import type { ProductItem } from '../../../../../../cloudfunctions/product/product.contracts'
import type { ProductBrandOption } from '../../../services/product.service'
import type { FlatCategoryOption } from '../../../utils'
import type { ReactElement } from 'react'

export interface ProductsTableProps {
    rows: ProductItem[]
    isLoading: boolean
    isMutating: boolean
    keyword: string
    categoryFilter: number | null
    brandFilter: number | null
    statusFilter: 0 | 1 | undefined
    categoryOptions: FlatCategoryOption[]
    brands: ProductBrandOption[]
    onKeywordChange: (keyword: string) => void
    onCategoryFilterChange: (categoryId: number | null) => void
    onBrandFilterChange: (brandId: number | null) => void
    onStatusFilterChange: (status: 0 | 1 | undefined) => void
    onResetFilters: () => void
    onEdit: (publicId: string) => void
    onClone: (id: number) => void
    onToggleStatus: (item: ProductItem) => void
    onDelete: (item: ProductItem) => void
}

export const ProductsTable = ({
    rows,
    isLoading,
    isMutating,
    keyword,
    categoryFilter,
    brandFilter,
    statusFilter,
    categoryOptions,
    brands,
    onKeywordChange,
    onCategoryFilterChange,
    onBrandFilterChange,
    onStatusFilterChange,
    onResetFilters,
    onEdit,
    onClone,
    onToggleStatus,
    onDelete,
}: ProductsTableProps): ReactElement => {
    const hasFilters =
        keyword.length > 0 || categoryFilter !== null || brandFilter !== null || statusFilter !== undefined

    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    className="max-w-xs"
                    placeholder="搜索商品标题或编码..."
                    value={keyword}
                    onChange={(event) => onKeywordChange(event.target.value)}
                />
                <Select
                    value={categoryFilter === null ? 'all' : String(categoryFilter)}
                    onValueChange={(next) => {
                        if (next === null) return
                        onCategoryFilterChange(next === 'all' ? null : Number(next))
                    }}
                >
                    <SelectTrigger className="w-44">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">全部分类</SelectItem>
                        {categoryOptions.map((option) => (
                            <SelectItem key={option.id} value={String(option.id)}>
                                {'　'.repeat(option.depth)}
                                {option.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select
                    value={brandFilter === null ? 'all' : String(brandFilter)}
                    onValueChange={(next) => {
                        if (next === null) return
                        onBrandFilterChange(next === 'all' ? null : Number(next))
                    }}
                >
                    <SelectTrigger className="w-40">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">全部品牌</SelectItem>
                        {brands.map((brand) => (
                            <SelectItem key={brand.id} value={String(brand.id)}>
                                {brand.name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Select
                    value={statusFilter === undefined ? 'all' : String(statusFilter)}
                    onValueChange={(next) => {
                        if (next === null) return
                        if (next === 'all') onStatusFilterChange(undefined)
                        else onStatusFilterChange(next === '1' ? 1 : 0)
                    }}
                >
                    <SelectTrigger className="w-32">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="all">全部状态</SelectItem>
                        <SelectItem value="1">上架</SelectItem>
                        <SelectItem value="0">下架</SelectItem>
                    </SelectContent>
                </Select>
                <Button variant="outline" size="sm" disabled={!hasFilters} onClick={onResetFilters}>
                    重置筛选
                </Button>
            </div>
            {isLoading ? (
                <div className="flex flex-col gap-2">
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                    <Skeleton className="h-8 w-full" />
                </div>
            ) : rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">暂无商品</p>
            ) : (
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead>商品标题</TableHead>
                            <TableHead className="w-32">编码</TableHead>
                            <TableHead className="w-36">分类</TableHead>
                            <TableHead className="w-28">品牌</TableHead>
                            <TableHead className="w-24">建议售价</TableHead>
                            <TableHead className="w-20">库存</TableHead>
                            <TableHead className="w-20">SKU数</TableHead>
                            <TableHead className="w-20">状态</TableHead>
                            <TableHead className="w-72">操作</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {rows.map((item) => (
                            <TableRow key={item.id}>
                                <TableCell className="max-w-64 truncate">{item.title}</TableCell>
                                <TableCell className="font-mono text-xs">{item.code ?? '-'}</TableCell>
                                <TableCell>{item.categoryName ?? '-'}</TableCell>
                                <TableCell>{item.brandName ?? '-'}</TableCell>
                                <TableCell>¥{formatCentsToYuan(item.suggestPriceCents)}</TableCell>
                                <TableCell>{item.stock}</TableCell>
                                <TableCell>{item.skuCount}</TableCell>
                                <TableCell>{item.status === 1 ? '上架' : '下架'}</TableCell>
                                <TableCell>
                                    <div className="flex items-center gap-2">
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={isMutating}
                                            onClick={() => onEdit(item.publicId)}
                                        >
                                            编辑
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={isMutating}
                                            onClick={() => onClone(item.id)}
                                        >
                                            克隆
                                        </Button>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={isMutating}
                                            onClick={() => onToggleStatus(item)}
                                        >
                                            {item.status === 1 ? '下架' : '上架'}
                                        </Button>
                                        <DeleteConfirmButton
                                            tooltip={`删除商品 ${item.title}`}
                                            title="删除商品"
                                            description={`确定删除商品「${item.title}」？删除后其 SKU 将同步下架。`}
                                            onConfirm={() => onDelete(item)}
                                            props={{ disabled: isMutating }}
                                        />
                                    </div>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </div>
    )
}
