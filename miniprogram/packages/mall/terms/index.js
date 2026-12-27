/**
 * 静态协议页：按 page_key 渲染服务端受信任节点白名单 AST，并提供单独同意与撤回入口。
 * 复用约定：页面只调用 services/content 与 services/mall/compliance；不使用 DOMPurify。
 * 关键约束：rich-text 仅渲染白名单标签与属性；同意/撤回留痕由服务端按顾客身份记录。
 */
import { fetchStaticPage } from '../../../services/content'
import { upsertConsent } from '../../../services/mall/compliance'

const RICH_TAGS = { p: 'p', h2: 'h2', h3: 'h3', li: 'li', a: 'a', img: 'img' }

function toRichNodes(ast) {
    return (ast || []).map((node) => {
        const name = RICH_TAGS[node.type]
        if (!name) return null
        const attrs = {}
        if (node.src) attrs.src = node.src
        if (node.href) attrs.href = node.href
        if (node.alt) attrs.alt = node.alt
        return { name, attrs, children: node.text ? [{ type: 'text', text: node.text }] : [] }
    }).filter(Boolean)
}

Page({
    data: { pageKey: 'privacy', title: '', richNodes: [], version: '', message: '' },
    onLoad(options) {
        const pageKey = options.pageKey || 'privacy'
        this.setData({ pageKey })
        this.load()
    },
    async load() {
        try {
            const result = await fetchStaticPage(this.data.pageKey)
            this.setData({
                title: result.title || '',
                richNodes: toRichNodes(result.nodes),
                version: result.version || '',
                message: '',
            })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    async handleAgree() {
        await this.recordConsent(true)
    },
    async handleRevoke() {
        await this.recordConsent(false)
    },
    async recordConsent(agreed) {
        try {
            await upsertConsent('PRIVACY_POLICY', this.data.version || 'v1', agreed)
            this.setData({ message: agreed ? '已记录同意' : '已撤回同意' })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
})
