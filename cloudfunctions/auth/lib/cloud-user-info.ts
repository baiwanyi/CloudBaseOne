/**
 * 网关用户资料查询：读取令牌核验阶段缓存的用户资料，供登录建号同步使用。
 * 复用约定：只读 admin-verifier 的进程内缓存，不再次网络请求、不接触管理面密钥。
 * 关键约束：缓存未命中返回 null，由调用方降级为空资料，不阻断登录。
 */
import { readVerifiedProfile } from './admin-verifier'
import type { CloudProfileLookup } from './user-directory'

/** 创建网关资料查询器：读取最近核验通过的资料（email/nickname/avatar） */
export function createEndUserProfileLookup(): CloudProfileLookup {
    return async (uid): Promise<{ email: string; nickname: string; avatar: string } | null> => {
        const profile = readVerifiedProfile(uid)
        return profile === null ? null : { ...profile }
    }
}
