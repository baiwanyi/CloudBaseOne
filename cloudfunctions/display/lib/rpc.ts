/**
 * 外向屏轮播 RPC 端口：把配置读写与匿名读取封装为类型化调用。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public 下 SECURITY DEFINER 函数。
 * 关键约束：全部参数化传参、不拼接 SQL；租户由守卫注入，RPC 业务错误码归一为可观测中文提示。
 */
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { DisplayRequestError } from './response'
import type { DisplayFunctionConfig } from './config'

const RPC_STATUS: Readonly<Record<string, number>> = {
    INVALID_PLAYLIST_NAME: 400,
    INVALID_PLAY_MODE: 400,
    INVALID_TRANSITION: 400,
    INVALID_INTERVAL: 400,
    PLAYLIST_FILE_NOT_FOUND: 400,
    PLAYLIST_NOT_FOUND: 404,
}

export interface DisplayRpc {
    adminList(tenantId: number): Promise<unknown>
    save(
        tenantId: number,
        input: {
            readonly playlistId: number | null
            readonly storeId: number | null
            readonly name: string
            readonly playMode: string
            readonly transition: string
            readonly intervalSeconds: number
            readonly isEnabled: boolean
            readonly fileIds: readonly number[]
        },
    ): Promise<unknown>
    remove(tenantId: number, playlistId: number): Promise<unknown>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: DisplayFunctionConfig): DisplayRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.accessKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message
            const code = Object.keys(RPC_STATUS).find((item) => message.includes(item))
            if (code !== undefined) {
                throw new DisplayRequestError(RPC_STATUS[code] ?? 400, code, '轮播配置参数不合法或文件不存在')
            }
            throw new Error(message.length > 0 ? message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }

    return {
        adminList: (tenantId) => call('display_playlist_admin_list', { p_tenant_id: tenantId }),
        save: (tenantId, input) => call('display_playlist_save', {
            p_tenant_id: tenantId,
            p_playlist_id: input.playlistId,
            p_store_id: input.storeId,
            p_name: input.name,
            p_play_mode: input.playMode,
            p_transition: input.transition,
            p_interval_seconds: input.intervalSeconds,
            p_is_enabled: input.isEnabled,
            p_file_ids: [...input.fileIds],
        }),
        remove: (tenantId, playlistId) => call('display_playlist_delete', {
            p_tenant_id: tenantId,
            p_playlist_id: playlistId,
        }),
    }
}
