/**
 * 内容下架联动客户端：内容保存/发布/删除后通知静态站点云函数立即清理线上对象。
 * 复用约定：经网关调用 /content/sites/internal/unpublish，服务间令牌鉴权；端点契约由 @packages/contracts 提供。
 * 关键约束：请求配置 8 秒超时避免挂起；回调失败仅以 info 级记录可观测告警，不阻断内容保存，由站点侧一键同步兜底。
 */
import { SiteEndpoint } from '@packages/contracts'
import type { ContentFunctionConfig } from './config'

export interface SiteUnpublishInput {
    readonly publicId?: string
    readonly postId?: number
}

export interface SiteUnpublishClient {
    notifyUnpublish(input: SiteUnpublishInput): Promise<void>
}

/** 构造基于 fetch 的服务间下架通知客户端 */
export function createSiteUnpublishClient(config: ContentFunctionConfig): SiteUnpublishClient {
    return {
        notifyUnpublish: async (input): Promise<void> => {
            const token = config.siteInternalToken
            if (token === null || token.length === 0) return
            const url = `https://${config.envId}.service.tcloudbase.com${SiteEndpoint.INTERNAL_UNPUBLISH}`
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'content-type': 'application/json',
                        'x-site-internal-token': token,
                    },
                    body: JSON.stringify(input),
                    signal: AbortSignal.timeout(8000),
                })
                if (!response.ok) {
                    console.info(`[static-sites] 内容下架同步失败：HTTP ${response.status}`)
                }
            } catch (error) {
                const reason = error instanceof Error ? error.message : '未知错误'
                console.info(`[static-sites] 内容下架同步异常：${reason}`)
            }
        },
    }
}
