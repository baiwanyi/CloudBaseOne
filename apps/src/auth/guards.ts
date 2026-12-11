/**
 * 路由守卫挂载点：当前阶段不启用登录与权限校验，所有路由直接放行。
 * 复用约定：保留 loader 的调用形态，后续恢复认证时只需替换本文件的实现。
 * 关键约束：放行状态下不探测会话、不读取权限、不写入任何用户缓存。
 */
import type { LoaderFunctionArgs } from 'react-router'

export async function authLoader(_args: LoaderFunctionArgs): Promise<null> {
    return null
}

export function permissionLoader(_required: string): () => null {
    return () => null
}
