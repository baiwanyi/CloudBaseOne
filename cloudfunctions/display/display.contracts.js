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
};
