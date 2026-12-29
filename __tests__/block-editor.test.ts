/**
 * 块编辑器模型层测试：覆盖 Markdown 解析/序列化往返、块命令与撤销重做历史。
 * 复用约定：只测纯函数，不依赖 DOM 与网络，id 生成器注入确定性序列。
 * 关键约束：断言以块类型、内容与 raw 文本为准，不绑定具体随机 id。
 */
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
    createEditorState,
    editorReducer,
    HISTORY_LIMIT,
    HISTORY_MERGE_WINDOW_MS,
    isEditableBlock,
} from '@apps/pages/Content/editor/model/commands'
import type { EditorAction, EditorState as State } from '@apps/pages/Content/editor/model/commands'
import { renderInlineMarkdown } from '@apps/pages/Content/editor/model/inline'
import {
    createBlock,
    parseMarkdown,
    serializeBlock,
    serializeDocument,
} from '@apps/pages/Content/editor/model/markdown'
import { collectOutlineItems } from '@apps/pages/Content/editor/model/outline'
import type {
    Block,
    BlockDocument,
    CodeBlock,
    HeadingBlock,
    ImageBlock,
    ListBlock,
    ParagraphBlock,
    QuoteBlock,
} from '@apps/pages/Content/editor/model/types'
import { countDocumentChars } from '@apps/pages/Content/editor/model/word-count'

const createIdFactory = (): (() => string) => {
    let counter = 0
    return (): string => {
        counter += 1
        return `blk-${counter}`
    }
}

const countBlocksOfType = (state: State, type: Block['type']): number =>
    state.doc.blocks.filter((block) => block.type === type).length

const dispatch = (state: State, action: EditorAction): State => editorReducer(state, action)

describe('Markdown 解析与序列化', () => {
    const markdown = [
        '# 主标题',
        '',
        '正文第一行',
        '正文第二行',
        '',
        '- 无序一',
        '- 无序二',
        '',
        '1. 有序一',
        '2. 有序二',
        '',
        '> 引用一',
        '> 引用二',
        '',
        '```ts',
        'const a = 1',
        '```',
        '',
        '![冬季仓库](https://cdn.example.com/a.png)',
        '',
        '---',
    ].join('\n')

    it('解析常见顶层块并保留各块原文', () => {
        const blocks = parseMarkdown(markdown, createIdFactory())
        expect(blocks.map((block) => block.type)).toEqual([
            'heading',
            'paragraph',
            'list',
            'list',
            'quote',
            'code',
            'image',
            'divider',
        ])
        const heading = blocks[0] as HeadingBlock
        expect(heading.level).toBe(1)
        expect(heading.text).toBe('主标题')
        const paragraph = blocks[1] as ParagraphBlock
        expect(paragraph.text).toBe('正文第一行\n正文第二行')
        const unordered = blocks[2] as ListBlock
        expect(unordered.ordered).toBe(false)
        expect(unordered.items).toEqual(['无序一', '无序二'])
        const ordered = blocks[3] as ListBlock
        expect(ordered.ordered).toBe(true)
        expect(ordered.items).toEqual(['有序一', '有序二'])
        const quote = blocks[4] as QuoteBlock
        expect(quote.text).toBe('引用一\n引用二')
        const code = blocks[5] as CodeBlock
        expect(code.language).toBe('ts')
        expect(code.code).toBe('const a = 1')
        const image = blocks[6] as ImageBlock
        expect(image.alt).toBe('冬季仓库')
        expect(image.url).toBe('https://cdn.example.com/a.png')
    })

    it('未编辑文档序列化后与原 Markdown 完全一致', () => {
        const blocks = parseMarkdown(markdown, createIdFactory())
        expect(serializeDocument({ blocks })).toBe(markdown)
    })

    it('空字符串解析为空数组，CRLF 规范化为 LF', () => {
        expect(parseMarkdown('', createIdFactory())).toEqual([])
        const blocks = parseMarkdown('# 标题\r\n\r\n正文', createIdFactory())
        expect(blocks.map((block) => block.type)).toEqual(['heading', 'paragraph'])
        expect(serializeDocument({ blocks })).toBe('# 标题\n\n正文')
    })

    it('标题的闭合井号不计入文本，原始行仍保留在 raw 中', () => {
        const blocks = parseMarkdown('## 小节 ##', createIdFactory())
        const heading = blocks[0] as HeadingBlock
        expect(heading.level).toBe(2)
        expect(heading.text).toBe('小节')
        expect(heading.raw).toBe('## 小节 ##')
    })

    it('嵌套列表、表格与 HTML 退化为 raw 块并保留原文', () => {
        const nested = ['- 外层', '  - 内层'].join('\n')
        const table = ['| 列一 | 列二 |', '| --- | --- |', '| 甲 | 乙 |'].join('\n')
        const html = '<div class="note">提示</div>'
        const blocks = parseMarkdown([nested, '', table, '', html].join('\n'), createIdFactory())
        expect(blocks.map((block) => block.type)).toEqual(['raw', 'raw', 'raw'])
        expect(serializeDocument({ blocks })).toBe([nested, table, html].join('\n\n'))
    })

    it('代码块包含反引号时自动加长围栏并保持可解析', () => {
        const codeBlock: Block = {
            id: 'code-1',
            type: 'code',
            language: 'md',
            code: '```js\nconst a = 1\n```',
            raw: '',
        }
        const serialized = serializeBlock(codeBlock)
        expect(serialized.startsWith('````md\n')).toBe(true)
        const reparsed = parseMarkdown(serialized, createIdFactory())
        const code = reparsed[0] as CodeBlock
        expect(code.type).toBe('code')
        expect(code.language).toBe('md')
        expect(code.code).toBe(codeBlock.type === 'code' ? codeBlock.code : '')
    })

    it('空块不参与序列化，分隔线始终保留', () => {
        const blocks: Block[] = [
            { id: 'a', type: 'paragraph', text: '   ', raw: '' },
            { id: 'b', type: 'heading', level: 2, text: '', raw: '' },
            { id: 'c', type: 'divider', raw: '---' },
        ]
        expect(serializeDocument({ blocks })).toBe('---')
    })

    it('createBlock 返回各类型默认内容，图片地址带空格时用尖括号包裹', () => {
        const createId = createIdFactory()
        const heading = createBlock('heading', createId) as HeadingBlock
        expect(heading.level).toBe(2)
        expect(serializeBlock({ ...heading, text: '小节' })).toBe('## 小节')
        const image = createBlock('image', createId) as ImageBlock
        expect(image.url).toBe('')
        expect(serializeBlock({ ...image, alt: '图', url: 'https://cdn.example.com/a b.png' })).toBe(
            '![图](<https://cdn.example.com/a b.png>)',
        )
    })
})

describe('字数统计与标题大纲', () => {
    it('按去空白字符数统计正文，剥离行内标记且图片与分隔线不计数', () => {
        const markdown = [
            '# 大标题',
            '',
            '**粗体** 与 [链接](https://example.com) 与 `code`',
            '',
            '- 第一项',
            '- 第二项',
            '',
            '```ts',
            'const a = 1',
            '```',
            '',
            '![图片](https://cdn.example.com/a.png)',
            '',
            '---',
        ].join('\n')
        const state = createEditorState(markdown, createIdFactory())
        expect(state.doc.blocks.map((block) => block.type)).toEqual([
            'heading',
            'paragraph',
            'list',
            'code',
            'image',
            'divider',
        ])
        expect(countDocumentChars(state.doc)).toBe(27)
    })

    it('原文块按原文去空白计数，空文档为 0', () => {
        const doc: BlockDocument = {
            blocks: [{ id: 'raw-1', type: 'raw', markdown: '| a | b |\n| - | - |', raw: '' }],
        }
        expect(countDocumentChars(doc)).toBe(10)
        expect(countDocumentChars(createEditorState('', createIdFactory()).doc)).toBe(0)
    })

    it('标题大纲只收录二至四级非空标题并剥离行内标记', () => {
        const markdown = [
            '# 一级标题',
            '',
            '## **二级** 标题',
            '',
            '#### 四级 `标题`',
            '',
            '##### 五级标题',
            '',
            '### ',
            '',
            '正文',
        ].join('\n')
        const state = createEditorState(markdown, createIdFactory())
        const items = collectOutlineItems(state.doc)
        expect(items).toEqual([
            { blockId: state.doc.blocks[1].id, level: 2, text: '二级 标题' },
            { blockId: state.doc.blocks[2].id, level: 4, text: '四级 标题' },
        ])
    })
})

describe('行内 Markdown 渲染', () => {
    const renderInline = (text: string): string =>
        renderToStaticMarkup(createElement(Fragment, null, ...renderInlineMarkdown(text)))

    it('渲染粗体、行内代码、删除线与软换行', () => {
        const html = renderInline('**粗体** 与 `code` 与 ~~删除~~\n第二行')
        expect(html).toContain('<strong>粗体</strong>')
        expect(html).toContain('<code')
        expect(html).toContain('code</code>')
        expect(html).toContain('<del>删除</del>')
        expect(html).toContain('<br/>')
    })

    it('外链加安全的 rel 属性，非白名单协议只输出文本', () => {
        const external = renderInline('[官网](https://example.com)')
        expect(external).toContain('href="https://example.com"')
        expect(external).toContain('target="_blank"')
        expect(external).toContain('rel="noopener noreferrer"')
        const dangerous = renderInline('[危险](javascript:alert(1))')
        expect(dangerous).not.toContain('href="javascript:')
        expect(dangerous).toContain('[危险](javascript:alert(1))')
    })

    it('原始 HTML 被转义输出，下划线单词不触发斜体', () => {
        const html = renderInline('<script>alert(1)</script> snake_case_name')
        expect(html).not.toContain('<script>')
        expect(html).toContain('&lt;script&gt;')
        expect(html).not.toContain('<em>')
        expect(html).toContain('snake_case_name')
    })
})

describe('块编辑器 reducer', () => {
    const initial = (): State => createEditorState('# 标题\n\n正文', createIdFactory())

    it('空正文初始化出一个空段落块，且未选中任何块', () => {
        const state = createEditorState('', createIdFactory())
        expect(state.doc.blocks).toHaveLength(1)
        expect(state.doc.blocks[0].type).toBe('paragraph')
        expect(state.selectedId).toBeNull()
        expect(state.editingId).toBeNull()
        expect(state.isDirty).toBe(false)
    })

    it('选择文本块进入编辑态，选择图片块只选中不进入编辑', () => {
        const state = createEditorState('![图](https://cdn.example.com/a.png)\n\n正文', createIdFactory())
        const imageId = state.doc.blocks[0].id
        const paragraphId = state.doc.blocks[1].id
        const afterImage = dispatch(state, { type: 'select', id: imageId })
        expect(afterImage.selectedId).toBe(imageId)
        expect(afterImage.editingId).toBeNull()
        const afterParagraph = dispatch(afterImage, { type: 'select', id: paragraphId })
        expect(afterParagraph.editingId).toBe(paragraphId)
        expect(afterParagraph.pendingCaret).toEqual({ blockId: paragraphId, offset: 'end' })
        const cleared = dispatch(afterParagraph, { type: 'select', id: null })
        expect(cleared.selectedId).toBeNull()
        expect(cleared.editingId).toBeNull()
        expect(isEditableBlock(state.doc.blocks[0])).toBe(false)
        expect(isEditableBlock(state.doc.blocks[1])).toBe(true)
    })

    it('插入块后重新生成 raw 并选中，文本块进入编辑态', () => {
        const state = initial()
        const headingId = state.doc.blocks[0].id
        const paragraph: ParagraphBlock = { id: 'new-block', type: 'paragraph', text: '新增段落', raw: '' }
        const inserted = dispatch(state, {
            type: 'insert',
            block: paragraph,
            afterId: headingId,
        })
        expect(inserted.doc.blocks[1].raw).toBe('新增段落')
        expect(inserted.selectedId).toBe('new-block')
        expect(inserted.editingId).toBe('new-block')
        expect(inserted.pendingCaret).toEqual({ blockId: 'new-block', offset: 0 })
        expect(inserted.past).toHaveLength(1)
        expect(inserted.isDirty).toBe(true)
        const divider = createBlock('divider', createIdFactory())
        const appended = dispatch(inserted, { type: 'insert', block: divider, afterId: null })
        expect(appended.doc.blocks[appended.doc.blocks.length - 1].type).toBe('divider')
        expect(appended.editingId).toBeNull()
    })

    it('连续编辑在合并窗口内只记一条历史，窗口外或换块另起一条', () => {
        const state = createEditorState('正文', createIdFactory())
        const id = state.doc.blocks[0].id
        const first = dispatch(state, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '正文改', raw: '' },
            at: 1_000,
        })
        expect(first.past).toHaveLength(1)
        expect(first.doc.blocks[0].raw).toBe('正文改')
        const merged = dispatch(first, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '正文改再改', raw: '' },
            at: 1_000 + HISTORY_MERGE_WINDOW_MS - 1,
        })
        expect(merged.past).toHaveLength(1)
        const nextWindow = dispatch(merged, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '正文改再改三', raw: '' },
            at: 1_000 + HISTORY_MERGE_WINDOW_MS * 2,
        })
        expect(nextWindow.past).toHaveLength(2)
        const same = dispatch(nextWindow, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '正文改再改三', raw: '' },
            at: 1_000 + HISTORY_MERGE_WINDOW_MS * 3,
        })
        expect(same).toBe(nextWindow)
    })

    it('删除块后选中相邻块，仅剩一块时忽略删除', () => {
        const state = initial()
        const [first, second] = state.doc.blocks
        const removedFirst = dispatch(state, { type: 'remove', id: first.id })
        expect(removedFirst.doc.blocks).toHaveLength(1)
        expect(removedFirst.selectedId).toBe(second.id)
        expect(removedFirst.editingId).toBeNull()
        const ignored = dispatch(removedFirst, { type: 'remove', id: second.id })
        expect(ignored).toBe(removedFirst)
    })

    it('移动块支持 beforeId 与末尾追加，相同顺序不产生历史', () => {
        const state = createEditorState('一\n\n二\n\n三', createIdFactory())
        const [a, b, c] = state.doc.blocks
        const movedBefore = dispatch(state, { type: 'move', id: a.id, beforeId: c.id })
        expect(movedBefore.doc.blocks.map((block) => block.raw)).toEqual(['二', '一', '三'])
        const movedTail = dispatch(state, { type: 'move', id: a.id, beforeId: null })
        expect(movedTail.doc.blocks.map((block) => block.raw)).toEqual(['二', '三', '一'])
        expect(dispatch(state, { type: 'move', id: a.id, beforeId: b.id })).toBe(state)
        expect(dispatch(state, { type: 'move', id: a.id, beforeId: a.id })).toBe(state)
    })

    it('拆分段落：前半留在原块，后半成为新段落并定位到新块开头', () => {
        const state = createEditorState('hello world', createIdFactory())
        const id = state.doc.blocks[0].id
        const split = dispatch(state, { type: 'split', id, offset: 5, newId: 'new-1' })
        expect(split.doc.blocks.map((block) => block.raw)).toEqual(['hello', ' world'])
        const next = split.doc.blocks[1] as ParagraphBlock
        expect(next.id).toBe('new-1')
        expect(split.selectedId).toBe('new-1')
        expect(split.editingId).toBe('new-1')
        expect(split.pendingCaret).toEqual({ blockId: 'new-1', offset: 0 })
        const clamped = dispatch(state, { type: 'split', id, offset: 999, newId: 'new-2' })
        expect(clamped.doc.blocks[1].raw).toBe('')
    })

    it('拆分标题产生段落块，拆分代码与列表不生效', () => {
        const headingState = createEditorState('# 标题文字', createIdFactory())
        const headingId = headingState.doc.blocks[0].id
        const split = dispatch(headingState, { type: 'split', id: headingId, offset: 2, newId: 'tail' })
        expect(split.doc.blocks[0].raw).toBe('# 标题')
        expect(split.doc.blocks[1].type).toBe('paragraph')
        expect(split.doc.blocks[1].raw).toBe('文字')
        const codeState = createEditorState('```\ncode\n```', createIdFactory())
        const codeId = codeState.doc.blocks[0].id
        expect(dispatch(codeState, { type: 'split', id: codeId, offset: 2, newId: 'x' })).toBe(codeState)
    })

    it('向前合并同类型文本块，不同类型且非空时不合并，空块向前移除', () => {
        const state = createEditorState('第一段\n\n第二段', createIdFactory())
        const [first, second] = state.doc.blocks
        const merged = dispatch(state, { type: 'mergePrev', id: second.id })
        expect(merged.doc.blocks).toHaveLength(1)
        expect(merged.doc.blocks[0].raw).toBe('第一段第二段')
        expect(merged.selectedId).toBe(first.id)
        expect(merged.editingId).toBe(first.id)
        const mixed = createEditorState('# 标题\n\n段落', createIdFactory())
        const mixedId = mixed.doc.blocks[1].id
        expect(dispatch(mixed, { type: 'mergePrev', id: mixedId })).toBe(mixed)
        const withEmptyBase = createEditorState('第一段\n\n第二段', createIdFactory())
        const secondId = withEmptyBase.doc.blocks[1].id
        const withEmpty = dispatch(withEmptyBase, {
            type: 'update',
            id: secondId,
            block: { id: secondId, type: 'paragraph', text: '   ', raw: '' },
            at: 1,
        })
        expect(withEmpty.doc.blocks[1].raw).toBe('   ')
        const removed = dispatch(withEmpty, { type: 'mergePrev', id: secondId })
        expect(removed.doc.blocks).toHaveLength(1)
        expect(removed.selectedId).toBe(withEmpty.doc.blocks[0].id)
    })

    it('向后合并同类型文本块，下一块为空时直接移除', () => {
        const state = createEditorState('第一段\n\n第二段', createIdFactory())
        const [first] = state.doc.blocks
        const merged = dispatch(state, { type: 'mergeNext', id: first.id })
        expect(merged.doc.blocks).toHaveLength(1)
        expect(merged.doc.blocks[0].raw).toBe('第一段第二段')
        const withEmptyBase = createEditorState('第一段\n\n第二段', createIdFactory())
        const firstId = withEmptyBase.doc.blocks[0].id
        const secondId = withEmptyBase.doc.blocks[1].id
        const withEmpty = dispatch(withEmptyBase, {
            type: 'update',
            id: secondId,
            block: { id: secondId, type: 'paragraph', text: '   ', raw: '' },
            at: 1,
        })
        const removed = dispatch(withEmpty, { type: 'mergeNext', id: firstId })
        expect(removed.doc.blocks).toHaveLength(1)
        expect(removed.doc.blocks[0].raw).toBe('第一段')
    })

    it('撤销恢复旧文档并可重做，撤销后新编辑清空重做栈', () => {
        const state = createEditorState('正文', createIdFactory())
        const id = state.doc.blocks[0].id
        const edited = dispatch(state, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '新正文', raw: '' },
            at: 10,
        })
        const undone = dispatch(edited, { type: 'undo' })
        expect(undone.doc.blocks[0].raw).toBe('正文')
        expect(undone.future).toHaveLength(1)
        expect(undone.editingId).toBeNull()
        const redone = dispatch(undone, { type: 'redo' })
        expect(redone.doc.blocks[0].raw).toBe('新正文')
        const branched = dispatch(undone, {
            type: 'update',
            id,
            block: { id, type: 'paragraph', text: '另一版', raw: '' },
            at: 20,
        })
        expect(branched.future).toHaveLength(0)
        expect(dispatch(initial(), { type: 'undo' })).toEqual(initial())
    })

    it('历史栈超过上限后丢弃最早的快照', () => {
        let state = createEditorState('正文', createIdFactory())
        const id = state.doc.blocks[0].id
        for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
            state = dispatch(state, {
                type: 'update',
                id,
                block: { id, type: 'paragraph', text: `第 ${index} 版`, raw: '' },
                at: index * (HISTORY_MERGE_WINDOW_MS + 1),
            })
        }
        expect(state.past).toHaveLength(HISTORY_LIMIT)
    })

    it('不可编辑类型合并与拆分不受支持', () => {
        const state = createEditorState('![图](https://cdn.example.com/a.png)\n\n---', createIdFactory())
        const image = state.doc.blocks[0]
        const divider = state.doc.blocks[1]
        expect(dispatch(state, { type: 'mergePrev', id: divider.id })).toBe(state)
        expect(dispatch(state, { type: 'split', id: image.id, offset: 1, newId: 'x' })).toBe(state)
        expect(countBlocksOfType(state, 'image')).toBe(1)
    })
})
