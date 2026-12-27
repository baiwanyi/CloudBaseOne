/**
 * 文件服务契约：声明文件列表、详情、删除、登记、直传凭证、签名链接与用量统计的端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，admin 端点路径含 /service 前缀；由 cloudfunctions/service 与 apps/src/pages/Uploads 共用。
 * 关键约束：文件 URL 必须为 http/https；上传凭证按 MD5 二级分桶且仅限图片白名单；文件存在业务引用时删除被拒绝。
 */

/** 文件端点相对路径 */
export const FileEndpoint = {
    LIST: '/service/file/list',
    GET: '/service/file/get',
    DELETE: '/service/file/delete',
    RECORD: '/service/file/record',
    UPLOAD_TOKEN: '/service/file/upload-token',
    SIGNED_URL: '/service/file/signed-url',
    USAGE: '/service/file/usage',
} as const

export type FileEndpointValue = (typeof FileEndpoint)[keyof typeof FileEndpoint]

/** 文件服务权限码 */
export const FilePermission = {
    MANAGE: 'file:manage',
} as const

/** 文件归属模块 */
export type FileModule = 'avatar' | 'product' | 'doc' | 'attachment'

export const FILE_MODULE_LABELS: Readonly<Record<FileModule, string>> = {
    avatar: '头像',
    product: '商品',
    doc: '文档',
    attachment: '附件',
}

/** 允许直传的图片与视频扩展名 */
export type FileImageExtension = 'jpg' | 'jpeg' | 'png' | 'gif' | 'bmp' | 'webp'
export type FileVideoExtension = 'mp4' | 'webm' | 'ogg'
export type FileMediaExtension = FileImageExtension | FileVideoExtension

/** 直传凭证请求：md5 为 32 位十六进制摘要，ext 限图片与视频白名单 */
export interface FileUploadTokenInput {
    module: FileModule
    md5: string
    ext: FileMediaExtension
}

/** 直传凭证结果：fileKey 为对象路径，uploadUrl 与 token 用于云存储直传 */
export interface FileUploadTokenResult {
    fileKey: string
    uploadUrl: string
    token: string
    ext: FileMediaExtension
}

/** 公开只读签名链接请求 */
export interface FileSignedUrlInput {
    id: number
    expiresInSeconds?: number
}

/** 公开只读签名链接结果 */
export interface FileSignedUrlResult {
    url: string
    expiresIn: number
}

/** 文件列表项 */
export interface FileItem {
    id: number
    fileName: string
    storageName: string
    mimeType: string
    sizeBytes: number
    fileUrl: string
    storagePath: string
    md5: string | null
    uploaderId: string | null
    module: FileModule
    createdAt: string
    relationCount: number
}

/** 文件引用关系项 */
export interface FileRelationItem {
    id: number
    fileId: number
    refType: string
    refId: number
    refField: string
    createdAt: string
}

/** 文件详情（含引用列表） */
export interface FileDetail extends FileItem {
    relations: FileRelationItem[]
}

/** 文件列表入参 */
export interface FileListInput {
    page?: number
    pageSize?: number
    module?: FileModule
    keyword?: string
}

/** 文件分页结果 */
export interface FileListResult {
    items: FileItem[]
    total: number
    page: number
    pageSize: number
}

/** 文件登记入参：直传成功后由服务端登记元数据 */
export interface FileRecordInput {
    fileName: string
    storageName?: string
    mimeType: string
    sizeBytes: number
    fileUrl: string
    storagePath: string
    md5?: string | null
    module?: FileModule
}

/** 文件用量统计 */
export interface FileUsageResult {
    totalFiles: number
    totalSizeBytes: number
    byModule: Array<{ module: FileModule; fileCount: number; sizeBytes: number }>
}
