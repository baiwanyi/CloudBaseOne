/**
 * CSRF Token 存储：会话级 sessionStorage，不承载任何登录凭据。
 * 复用约定：请求工具统一从本模块读取 Token 并注入 X-CSRF-Token 头。
 * 关键约束：登录凭据与刷新令牌均由服务端 HttpOnly Cookie 管理，前端不读写凭据字段。
 */
const CSRF_KEY = 'cloudbaseone_csrf'

const safeSessionStorage = (): Storage | null =>
    typeof sessionStorage !== 'undefined' ? sessionStorage : null

export const getCsrfToken = (): string | null => {
    const storage = safeSessionStorage()
    if (!storage) return null
    return storage.getItem(CSRF_KEY) || null
}

export const setCsrfToken = (token: string | null): void => {
    const storage = safeSessionStorage()
    if (!storage) return
    if (token) storage.setItem(CSRF_KEY, token)
    else storage.removeItem(CSRF_KEY)
}

export const clearCsrfToken = (): void => {
    safeSessionStorage()?.removeItem(CSRF_KEY)
}

