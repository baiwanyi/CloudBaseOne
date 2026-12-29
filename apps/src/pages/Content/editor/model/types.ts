/**
 * 块编辑器数据模型：定义块类型联合、文档结构与编辑器运行态类型。
 * 复用约定：块与文档均为纯数据，由 markdown 解析、commands 的 reducer 读写，UI 层只读取与构造新块。
 * 关键约束：raw 保存每块的完整 Markdown 原文，未编辑块序列化时原样输出；仅建模 Markdown 可表达的内容，不引入需要后端改契约的属性。
 */

/** 块类型：文本类块、图片、分隔线与存量原样块 */
export type BlockType = 'heading' | 'paragraph' | 'list' | 'quote' | 'code' | 'image' | 'divider' | 'raw'

/** 标题层级：Markdown 仅支持 1 至 6 级 */
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6

/** 块的公共字段：稳定 id 与完整 Markdown 原文 */
export interface BlockBase {
    readonly id: string
    readonly raw: string
}

export interface HeadingBlock extends BlockBase {
    readonly type: 'heading'
    readonly level: HeadingLevel
    readonly text: string
}

export interface ParagraphBlock extends BlockBase {
    readonly type: 'paragraph'
    readonly text: string
}

export interface ListBlock extends BlockBase {
    readonly type: 'list'
    readonly ordered: boolean
    readonly items: readonly string[]
}

export interface QuoteBlock extends BlockBase {
    readonly type: 'quote'
    readonly text: string
}

export interface CodeBlock extends BlockBase {
    readonly type: 'code'
    readonly language: string
    readonly code: string
}

export interface ImageBlock extends BlockBase {
    readonly type: 'image'
    readonly url: string
    readonly alt: string
}

export interface DividerBlock extends BlockBase {
    readonly type: 'divider'
}

/** 存量原样块：承载无法结构化的 Markdown 原文（表格、嵌套列表、HTML 等），保证内容不丢失 */
export interface RawBlock extends BlockBase {
    readonly type: 'raw'
    readonly markdown: string
}

export type Block = HeadingBlock | ParagraphBlock | ListBlock | QuoteBlock | CodeBlock | ImageBlock | DividerBlock | RawBlock

export interface BlockDocument {
    readonly blocks: readonly Block[]
}

/** 排序落点：把拖动块放到目标块之前或之后 */
export interface BlockDropTarget {
    readonly blockId: string
    readonly placement: 'before' | 'after'
}

/** 编辑态光标请求：offset 为字符偏移，'end' 表示放到末尾 */
export interface CaretRequest {
    readonly blockId: string
    readonly offset: number | 'end'
}

/** 可插入菜单使用的块类型：不含存量原样块 */
export type InsertableBlockType = Exclude<BlockType, 'raw'>
