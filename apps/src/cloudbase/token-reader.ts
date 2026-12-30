/**
 * 访问令牌读取端口：由 CloudBaseAppProvider 注入 SDK 会话读取实现，供非 React 的请求层获取 Bearer 令牌。
 * 复用约定：请求层只调用 getAccessToken，不直接依赖 SDK 实例；Provider 未就绪或读取失败返回 null。
 * 关键约束：不额外缓存令牌副本、不落盘；令牌仅由 CloudBase Auth SDK 持久化管理。
 */
let reader: (() => Promise<string | null>) | null = null

/** 注册访问令牌读取实现；由 CloudBaseAppProvider 挂载时调用 */
export function registerAccessTokenReader(next: () => Promise<string | null>): void {
    reader = next
}

/** 读取当前 CloudBase Auth access_token；未就绪或读取失败返回 null */
export async function getAccessToken(): Promise<string | null> {
    if (reader === null) return null
    try {
        return await reader()
    } catch {
        return null
    }
}
