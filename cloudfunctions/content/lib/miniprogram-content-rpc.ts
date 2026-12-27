/**
 * 小程序静态内容源 RPC：按租户读取已发布售后模板与静态页原文及版本标识。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public.miniprogram_content_source。
 * 关键约束：参数化传参、不拼接 SQL；只返回标题、正文与版本，AST 编译在云函数内完成。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import type { ContentFunctionConfig } from './config'

export interface ContentSource {
    readonly postId: number
    readonly title: string
    readonly content: string
    readonly version: string
}

export interface MiniprogramContentRpc {
    source(tenantId: number, kind: 'aftersale_template' | 'page', key: string): Promise<ContentSource | null>
}

export function createMiniprogramContentRpc(config: ContentFunctionConfig): MiniprogramContentRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    return {
        async source(tenantId, kind, key) {
            const response = await getRdb().rpc<unknown>('miniprogram_content_source', {
                p_tenant_id: tenantId,
                p_kind: kind,
                p_key: key,
            })
            if (response.error !== null) {
                throw new Error(response.error.message || '静态内容读取失败')
            }
            const value = response.data
            if (!isRecord(value)) return null
            const postId = value['postId']
            const title = value['title']
            const content = value['content']
            const version = value['version']
            if (typeof postId !== 'number' || typeof title !== 'string' || typeof content !== 'string' || typeof version !== 'string') {
                return null
            }
            return { postId, title, content, version }
        },
    }
}
