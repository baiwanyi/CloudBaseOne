/**
 * 商品模块纯前端工具：分类树构建、扁平化与 SKU 规格组合生成。
 * 复用约定：输入输出均使用 @packages/contracts 共享类型，不依赖 React 与服务层。
 * 关键约束：父节点缺失的节点按根节点处理；规格为空或重复时按确定性顺序生成组合。
 */
import type { ProductCategoryItem, ProductCategoryNode, ProductInputType } from '../../../cloudfunctions/product/product.contracts'

/** 属性输入类型中文标签 */
export const INPUT_TYPE_LABELS: Readonly<Record<ProductInputType, string>> = {
    input: '文本输入',
    single: '单选',
    multi: '多选',
}

/** 扁平分类选项：附带层级深度，供下拉与缩进展示 */
export interface FlatCategoryOption {
    id: number
    parentId: number | null
    name: string
    depth: number
}

function sortNodes(nodes: ProductCategoryNode[]): void {
    nodes.sort((left, right) => {
        if (left.sort !== right.sort) return left.sort - right.sort
        return left.id - right.id
    })
    nodes.forEach((node) => sortNodes(node.children))
}

/** 将平铺分类列表组装为排序稳定的树（父节点不存在时视作根节点） */
export function buildCategoryTree(items: readonly ProductCategoryItem[]): ProductCategoryNode[] {
    const nodeMap = new Map<number, ProductCategoryNode>()
    items.forEach((item) => {
        nodeMap.set(item.id, { ...item, children: [] })
    })
    const roots: ProductCategoryNode[] = []
    nodeMap.forEach((node) => {
        const parent = node.parentId === null ? undefined : nodeMap.get(node.parentId)
        if (parent === undefined) roots.push(node)
        else parent.children.push(node)
    })
    sortNodes(roots)
    return roots
}

/** 将分类树按深度优先顺序展平 */
export function flattenCategoryTree(nodes: readonly ProductCategoryNode[], depth = 0): FlatCategoryOption[] {
    const result: FlatCategoryOption[] = []
    nodes.forEach((node) => {
        result.push({ id: node.id, parentId: node.parentId, name: node.name, depth })
        result.push(...flattenCategoryTree(node.children, depth + 1))
    })
    return result
}

/** 带层级的完整分类行：用于表格按树形缩进展示 */
export interface FlatCategoryRow {
    item: ProductCategoryItem
    depth: number
}

/** 将分类树展平为带完整字段的表格行 */
export function flattenCategoryRows(nodes: readonly ProductCategoryNode[], depth = 0): FlatCategoryRow[] {
    const result: FlatCategoryRow[] = []
    nodes.forEach((node) => {
        const { children, ...item } = node
        result.push({ item, depth })
        result.push(...flattenCategoryRows(children, depth + 1))
    })
    return result
}

/** 分类全名：父级不存在时退回分类名，用于父分类选择与展示 */
export function findCategoryLabel(items: readonly ProductCategoryItem[], id: number | null): string {
    if (id === null) return ''
    const target = items.find((item) => item.id === id)
    return target === undefined ? '' : target.name
}

/** 规格组表单结构：规格值与输入框文本一一对应 */
export interface SpecGroupDraft {
    name: string
    values: string[]
}

/** 单个 SKU 编辑草稿：specValue 为规格键值对 JSON 字符串 */
export interface SkuDraft {
    id?: number
    specName: string
    specValue: string
    price: string
    stock: number
    code: string
    image: string
}

/** 规格键值对 JSON 字符串规范化：解析后重新紧凑序列化，非法 JSON 原样返回 */
export function normalizeSpecValue(raw: string): string {
    try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            return JSON.stringify(parsed)
        }
    } catch {
        // 非法 JSON 交由调用方按原值处理
    }
    return raw
}

/** 生成规格组合草稿：保留同 specValue 已有行的价格/库存/编码/图片 */
export function generateSkuDrafts(specs: readonly SpecGroupDraft[], existing: readonly SkuDraft[]): SkuDraft[] {
    const validGroups = specs.filter((group) => group.name.trim() !== '' && group.values.length > 0)
    if (validGroups.length === 0) return []
    const specName = validGroups.map((group) => group.name).join(';')
    const existingMap = new Map(existing.map((item) => [normalizeSpecValue(item.specValue), item]))
    const result: SkuDraft[] = []

    const walk = (index: number, current: Record<string, string>): void => {
        if (index === validGroups.length) {
            const specValue = JSON.stringify(current)
            const previous = existingMap.get(specValue)
            result.push({
                ...(previous?.id === undefined ? {} : { id: previous.id }),
                specName,
                specValue,
                price: previous?.price ?? '0.00',
                stock: previous?.stock ?? 0,
                code: previous?.code ?? '',
                image: previous?.image ?? '',
            })
            return
        }
        const group = validGroups[index]
        if (group === undefined) return
        group.values.forEach((value) => {
            walk(index + 1, { ...current, [group.name]: value })
        })
    }
    walk(0, {})
    return result
}

/** 从规格草稿生成组合用的规格组：把逗号分隔文本拆成值数组 */
export function parseSpecValues(raw: string): string[] {
    return Array.from(
        new Set(
            raw
                .split(/[,，]/u)
                .map((item) => item.trim())
                .filter((item) => item.length > 0),
        ),
    )
}
