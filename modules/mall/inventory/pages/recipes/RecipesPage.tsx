/**
 * 配方管理页：选择成品维护物料配方，保存新版本、停用配方并查询预估可售。
 * 复用约定：查询与写操作由 useRecipesQuery/useRecipesMutations 提供，预估结果来自服务端。
 * 关键约束：仅成品可维护配方，物料不可重复；保存后旧版本停用并保留历史。
 */
'use client'

import { useState, type ReactElement } from 'react'
import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Badge } from '@components/ui/badge'
import { Button } from '@components/ui/button'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@components/ui/table'
import { useRecipesMutations } from './hook/useRecipesMutations'
import { useRecipesQuery } from './hook/useRecipesQuery'

interface DraftRow {
    materialSkuId: string
    quantity: string
}

export default function RecipesPage(): ReactElement {
    const [productSkuId, setProductSkuId] = useState<number | null>(null)
    const [draftRows, setDraftRows] = useState<DraftRow[] | null>(null)
    const [newMaterialId, setNewMaterialId] = useState('')
    const [newQuantity, setNewQuantity] = useState('')
    const { productOptions, materialOptions, recipe, isRecipeLoading, error } = useRecipesQuery(productSkuId)
    const { handleSave, handleDelete, handleEstimate, estimate, isSaving, actionError, clearActionError } =
        useRecipesMutations()
    const rows: DraftRow[] =
        draftRows ??
        (recipe?.items ?? []).map((item) => ({
            materialSkuId: String(item.materialSkuId),
            quantity: String(item.quantity),
        }))
    const updateRows = (updater: (previous: DraftRow[]) => DraftRow[]): void => {
        setDraftRows((previous) => updater(previous ?? rows))
    }
    const pageMessage = error ?? actionError
    const handleAddRow = (): void => {
        if (newMaterialId.length === 0 || newQuantity.trim().length === 0) return
        updateRows((previous) => [...previous, { materialSkuId: newMaterialId, quantity: newQuantity.trim() }])
        setNewMaterialId('')
        setNewQuantity('')
    }
    const handleSaveRecipe = (): void => {
        if (productSkuId === null) return
        clearActionError()
        handleSave({
            productSkuId,
            items: rows.map((row) => ({ materialSkuId: Number(row.materialSkuId), quantity: Number(row.quantity) })),
        })
    }
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>配方管理</AppTitle>
                <AppDescription>按成品维护物料用量配方，保存生成新版本并停用旧版本</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <div className="flex flex-wrap items-center gap-2">
                    <Select
                        value={productSkuId === null ? '' : String(productSkuId)}
                        onValueChange={(next) => {
                            if (next === null) return
                            clearActionError()
                            setDraftRows(null)
                            setProductSkuId(Number(next))
                        }}
                    >
                        <SelectTrigger className="w-64">
                            <SelectValue placeholder="选择成品 SKU" />
                        </SelectTrigger>
                        <SelectContent>
                            {productOptions.map((option) => (
                                <SelectItem key={option.id} value={String(option.id)}>
                                    #{option.id} {option.spuTitle} / {option.specName}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {recipe !== null && recipe.version > 0 && <Badge variant="secondary">当前版本 v{recipe.version}</Badge>}
                    {productSkuId !== null && (
                        <>
                            <Button variant="outline" disabled={isSaving} onClick={() => handleEstimate(productSkuId)}>
                                预估可售
                            </Button>
                            <Button
                                variant="destructive"
                                disabled={isSaving || recipe === null}
                                onClick={() => {
                                    clearActionError()
                                    handleDelete(productSkuId)
                                }}
                            >
                                停用配方
                            </Button>
                        </>
                    )}
                </div>
                {estimate !== null && estimate.productSkuId === productSkuId && (
                    <p className="text-sm text-muted-foreground">
                        预估可售：{estimate.estimatedCapacity} 份（
                        {estimate.mode === 'RECIPE'
                            ? `配方 v${estimate.recipeVersion ?? 0}，${estimate.materialCount} 项物料`
                            : '按自身库存'}
                        ）
                    </p>
                )}
                {productSkuId === null ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">请选择成品 SKU 查看或编辑配方</p>
                ) : isRecipeLoading ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">加载配方中...</p>
                ) : (
                    <>
                        <Table>
                            <TableHeader>
                                <TableRow>
                                    <TableHead>物料</TableHead>
                                    <TableHead>用量</TableHead>
                                    <TableHead>操作</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.map((row, index) => (
                                    <TableRow key={`${row.materialSkuId}-${index}`}>
                                        <TableCell>
                                            <Select
                                                value={row.materialSkuId}
                                                onValueChange={(next) => {
                                                    if (next === null) return
                                                    updateRows((previous) =>
                                                        previous.map((item, i) =>
                                                            i === index ? { ...item, materialSkuId: next } : item,
                                                        ),
                                                    )
                                                }}
                                            >
                                                <SelectTrigger className="w-64">
                                                    <SelectValue />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {materialOptions.map((option) => (
                                                        <SelectItem key={option.id} value={String(option.id)}>
                                                            #{option.id} {option.specName}（{option.unit}）
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </TableCell>
                                        <TableCell>
                                            <Input
                                                className="w-32"
                                                type="number"
                                                min={1}
                                                value={row.quantity}
                                                onChange={(event) =>
                                                    updateRows((previous) =>
                                                        previous.map((item, i) =>
                                                            i === index ? { ...item, quantity: event.target.value } : item,
                                                        ),
                                                    )
                                                }
                                            />
                                        </TableCell>
                                        <TableCell>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() =>
                                                    updateRows((previous) => previous.filter((_, i) => i !== index))
                                                }
                                            >
                                                移除
                                            </Button>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                        <div className="flex flex-wrap items-center gap-2">
                            <Select
                                value={newMaterialId}
                                onValueChange={(next) => {
                                    if (next !== null) setNewMaterialId(next)
                                }}
                            >
                                <SelectTrigger className="w-64">
                                    <SelectValue placeholder="选择物料" />
                                </SelectTrigger>
                                <SelectContent>
                                    {materialOptions.map((option) => (
                                        <SelectItem key={option.id} value={String(option.id)}>
                                            #{option.id} {option.specName}（{option.unit}）
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                            <Input
                                className="w-32"
                                type="number"
                                min={1}
                                placeholder="用量"
                                value={newQuantity}
                                onChange={(event) => setNewQuantity(event.target.value)}
                            />
                            <Button variant="outline" onClick={handleAddRow}>
                                添加物料
                            </Button>
                            <Button disabled={isSaving || rows.length === 0} onClick={handleSaveRecipe}>
                                保存配方
                            </Button>
                        </div>
                    </>
                )}
            </AppContent>
        </AppPage>
    )
}
