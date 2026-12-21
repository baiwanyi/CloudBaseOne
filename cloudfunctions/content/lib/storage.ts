/**
 * 内容云存储端口：为媒体库提供短期访问链接签发与云端文件删除能力。
 * 复用约定：复用 CloudBaseApp 单例与当前推荐的 storage.from() 接口，不调用已弃用的旧存储方法。
 * 关键约束：仅按服务端取得的云存储路径操作文件；签名链接有效期固定，错误统一归一为中文。
 */
import { CloudBaseApp } from 'cloudfunctionone/sdk'
import type { ContentFunctionConfig } from './config'

export interface ContentStorage {
    createSignedUrl(fileKey: string, expiresInSeconds: number): Promise<string>
    deleteFile(fileKey: string): Promise<void>
}

interface StorageResult<T> {
    readonly data: T | null
    readonly error: { readonly message?: string } | null
}

function unwrap<T>(result: StorageResult<T>, action: string): T {
    if (result.error !== null) {
        throw new Error(`${action}失败：${result.error.message ?? '未知错误'}`)
    }
    if (result.data === null) throw new Error(`${action}失败：存储服务未返回数据`)
    return result.data
}

/** 构造基于 CloudBase 云存储的媒体文件操作实现 */
export function createCloudBaseStorage(config: ContentFunctionConfig): ContentStorage {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        accessKey: config.apiKey,
    })
    const storage = app.getStorage()
    if (storage === null || storage === undefined) throw new Error('CloudBase 云存储未初始化')
    const bucket = storage.from()

    return {
        createSignedUrl: async (fileKey, expiresInSeconds) => {
            const result = await bucket.createSignedUrl(fileKey, expiresInSeconds)
            return unwrap(result, '生成媒体访问链接').signedUrl
        },
        deleteFile: async (fileKey) => {
            const result = await bucket.remove([fileKey])
            unwrap(result, '删除媒体文件')
        },
    }
}
