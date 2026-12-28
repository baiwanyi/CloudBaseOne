/**
 * CloudBase 前端配置解析，统一产出网关地址与环境配置。
 * 复用约定：环境变量经 Vite 注入 import.meta.env，字符串值集中在此收窄校验。
 * 关键约束：环境 ID 仅允许字母、数字、下划线与连字符；缺失时返回空配置而非伪造环境。
 */
import { DEFAULT_MEDIA_STORAGE_BUCKET } from '@packages/contracts'

const env = import.meta.env

const strEnv = (key: string): string | undefined => {
    const value = env[key]
    return typeof value === 'string' ? value : undefined
}

const sanitizeAbsoluteUrl = (raw?: string): string => {
    const value = raw?.trim()
    if (!value) return ''
    try {
        const url = new URL(value)
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
        return url.origin
    } catch {
        return ''
    }
}

const normalizeApiBase = (raw?: string): string => {
    const value = raw?.trim()
    if (!value) return '/api'
    const withLeadingSlash = value.startsWith('/') ? value : `/${value}`
    return withLeadingSlash.replace(/\/$/, '')
}

const extractEnvId = (raw?: string): string => {
    const envId = raw?.trim()
    if (!envId || !/^[a-zA-Z0-9_-]+$/.test(envId)) return ''
    return envId
}

export const API_BASE_URL = sanitizeAbsoluteUrl(strEnv('VITE_API_URL')) ||
    normalizeApiBase(strEnv('VITE_API_BASE'))

export interface CloudBaseConfig {
    env: string
    region: string
    accessKey?: string
}

/** 读取环境配置；未配置时返回 null，供启动阶段决定是否启用 CloudBase 能力 */
export function readCloudBaseConfig(): CloudBaseConfig | null {
    const envId = extractEnvId(strEnv('CLOUDBASE_ENV_ID'))
    if (!envId) return null
    const accessKey = strEnv('VITE_PUBLISHABLE_KEY')?.trim()
    return {
        env: envId,
        region: 'ap-shanghai',
        ...(accessKey ? { accessKey } : {}),
    }
}

/** 读取云存储桶名，未配置时使用默认值 cbos */
export function readMediaStorageBucket(): string {
    const bucket = strEnv('MEDIA_STORAGE_BUCKET')?.trim()
    if (!bucket) return DEFAULT_MEDIA_STORAGE_BUCKET
    return bucket
}

/** 强制解析环境配置，缺失时抛出可观测错误 */
export function resolveCloudBaseConfig(): CloudBaseConfig {
    const config = readCloudBaseConfig()
    if (!config) {
        throw new Error(
            '[cloudbaseone] CloudBase 环境 ID 未配置或格式非法：请在根目录 .env 设置 CLOUDBASE_ENV_ID',
        )
    }
    return config
}
