/**
 * 外向屏轮播管理服务：封装配置列表、保存与删除的云函数端点调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 发送 POST 并解包 V4 包络；端点取自 display.contracts。
 * 关键约束：管理端点凭会话鉴权，请求体不携带租户标识；仅传文件 ID 列表，媒体 URL 由服务端关联已登记文件。
 */
import { requestWithTenant } from '@apps/utils'
import {
    DisplayAdminEndpoint,
    type DisplayPlaylist,
    type DisplayPlayMode,
    type DisplayTransition,
} from '../../../../cloudfunctions/display/display.contracts'

export interface DisplayPlaylistSaveInput {
    readonly playlistId: number | null
    readonly storeId: number | null
    readonly name: string
    readonly playMode: DisplayPlayMode
    readonly transition: DisplayTransition
    readonly intervalSeconds: number
    readonly isEnabled: boolean
    readonly fileIds: readonly number[]
}

export function listDisplayPlaylists(): Promise<DisplayPlaylist[]> {
    return requestWithTenant<DisplayPlaylist[]>('', DisplayAdminEndpoint.LIST, {})
}

export function saveDisplayPlaylist(input: DisplayPlaylistSaveInput): Promise<DisplayPlaylist> {
    return requestWithTenant<DisplayPlaylist>('', DisplayAdminEndpoint.SAVE, {
        playlistId: input.playlistId,
        storeId: input.storeId,
        name: input.name,
        playMode: input.playMode,
        transition: input.transition,
        intervalSeconds: input.intervalSeconds,
        isEnabled: input.isEnabled,
        fileIds: [...input.fileIds],
    })
}

export function deleteDisplayPlaylist(id: number): Promise<boolean> {
    return requestWithTenant<boolean>('', DisplayAdminEndpoint.DELETE, { id })
}
