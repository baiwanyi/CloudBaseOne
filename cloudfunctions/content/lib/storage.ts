/**
 * 内容云存储端口：为媒体库提供短期访问链接签发与云端文件删除能力。
 * 复用约定：复用 CloudBaseApp 单例与当前推荐的 storage.from() 接口，不调用已弃用的旧存储方法。
 * 关键约束：仅按服务端取得的云存储路径操作文件；PG 存储必须显式指定 bucket，且实例延迟初始化避免模块加载副作用。
 */
import { CloudBaseApp } from 'cloudsdkone'
import { MEDIA_STORAGE_BUCKET } from '@packages/contracts'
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
    let cachedBucket: ReturnType<ReturnType<CloudBaseApp['getStorage']>['from']> | null = null

    const getBucket = (): ReturnType<ReturnType<CloudBaseApp['getStorage']>['from']> => {
        if (cachedBucket !== null) return cachedBucket
        const app = CloudBaseApp.getInstance({
            env: config.envId,
            ...(config.region === null ? {} : { region: config.region }),
            accessKey: config.apiKey,
        })
        const storage = app.getStorage()
        if (storage === null || storage === undefined) throw new Error('CloudBase 云存储未初始化')
        cachedBucket = storage.from(MEDIA_STORAGE_BUCKET)
        return cachedBucket
    }

    return {
        createSignedUrl: async (fileKey, expiresInSeconds) => {
            const result = await getBucket().createSignedUrl(fileKey, expiresInSeconds)
            return unwrap(result, '生成媒体访问链接').fullSignedURL
        },
        deleteFile: async (fileKey) => {
            const result = await getBucket().remove([fileKey])
            unwrap(result, '删除媒体文件')
        },
    }
}
