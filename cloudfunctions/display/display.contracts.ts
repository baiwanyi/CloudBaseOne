/**
 * 外向屏闲时轮播契约：声明管理端点与播放配置 DTO。
 * 复用约定：云函数侧自包含，管理页、常驻服务与外向屏播放端单向引用本文件；仅含类型与常量。
 * 关键约束：播放项仅含媒体 URL、MIME 与顺序白名单字段，不暴露上传者或存储路径。
 */

/** 管理端端点 */
export const DisplayAdminEndpoint = {
    LIST: '/display/admin/playlists',
    SAVE: '/display/admin/playlists/save',
    DELETE: '/display/admin/playlists/delete',
} as const

/** 轮播顺序模式 */
export type DisplayPlayMode = 'ORDER' | 'RANDOM'

/** 画面切换效果 */
export type DisplayTransition = 'FADE' | 'SLIDE' | 'NONE'

/** 管理端播放项 */
export interface DisplayPlaylistItem {
    readonly fileId: number
    readonly fileName: string
    readonly mimeType: string
    readonly url: string
    readonly sortOrder: number
}

/** 管理端轮播配置 */
export interface DisplayPlaylist {
    readonly id: number
    readonly storeId: number | null
    readonly name: string
    readonly playMode: DisplayPlayMode
    readonly transition: DisplayTransition
    readonly intervalSeconds: number
    readonly isEnabled: boolean
    readonly items: readonly DisplayPlaylistItem[]
}

/** 常驻服务下发与播放端消费的白名单播放项 */
export interface DisplayPublicItem {
    readonly url: string
    readonly mimeType: string
    readonly sortOrder: number
}

/** 常驻服务下发的闲时轮播配置 */
export interface DisplayPublicPlaylist {
    readonly playMode: DisplayPlayMode
    readonly transition: DisplayTransition
    readonly intervalSeconds: number
    readonly items: readonly DisplayPublicItem[]
}
