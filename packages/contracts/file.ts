/**
 * 文件服务契约：声明文件列表、详情、删除、登记、直传凭证、签名链接、用量统计、模块目录与上传策略的端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /service 前缀；由 cloudfunctions/service 与 apps/src/pages/Uploads 共用。
 * 关键约束：文件 URL 必须为 http/https；上传凭证按 MD5 二级分桶且仅限全局媒体白名单；模块策略只能是全局白名单的子集，大小上限不得超过全局上限；文件存在业务引用时删除被拒绝；基座仅内置 doc/attachment，业务模块经 fileModules 声明与模块 SQL/管理端同步扩展运行时目录。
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
    MODULES: '/service/file/modules',
    UPLOAD_POLICY: '/service/file/upload-policy',
    MODULE_UPSERT: '/service/admin/file-module/upsert',
    MODULE_DELETE: '/service/admin/file-module/delete',
    MODULE_ADMIN_LIST: '/service/admin/file-module/list',
    MODULE_SYNC: '/service/admin/file-module/sync',
} as const

export type FileEndpointValue = (typeof FileEndpoint)[keyof typeof FileEndpoint]

/** 文件服务权限码 */
export const FilePermission = {
    MANAGE: 'file:manage',
} as const

/** 文件归属模块键：运行时目录允许扩展，格式受 ^[a-z][a-z0-9_]{0,31}$ 约束 */
export type FileModule = string

/** 文件归属模块策略：仅允许在全局白名单内收紧，不允许扩大 */
export interface FileModulePolicy {
    readonly allowedMimes?: readonly string[]
    readonly allowedExtensions?: readonly string[]
}

/** 文件归属模块声明：业务模块在 module.ts 中声明并由模块 SQL/管理端同步写入 cbos.file_module */
export interface FileModuleDefinition {
    readonly key: FileModule
    readonly label: string
    readonly order?: number
    readonly maxBytes?: number | null
    readonly policy?: FileModulePolicy
}

/** 基座内置文件归属模块：仅文档与附件，不含业务模块分类 */
export const BASE_FILE_MODULES: readonly FileModuleDefinition[] = Object.freeze([
    { key: 'doc', label: '文档', order: 3 },
    { key: 'attachment', label: '附件', order: 4 },
])

/** 公开下发的模块目录项：供消费端渲染上传分类、筛选选项与上传策略 */
export interface FileModuleOption {
    key: FileModule
    label: string
    order: number
    maxBytes?: number | null
    policy?: FileModulePolicy
}

/** 管理端模块目录列表项：含停用项、来源与版本，仅管理端点下发 */
export interface FileModuleAdminItem extends FileModuleOption {
    status: 0 | 1
    source: 'base' | 'module' | 'admin'
    version: number
}

/** 管理端新增或更新模块选项入参 */
export interface FileModuleUpsertInput {
    key: string
    label: string
    order?: number
    status?: 0 | 1
    maxBytes?: number | null
    policy?: FileModulePolicy
    version?: number
}

/** 管理端按模块声明同步目录的入参 */
export interface FileModuleSyncInput {
    modules: readonly FileModuleDefinition[]
}

/** 模块声明同步结果 */
export interface FileModuleSyncResult {
    inserted: number
    skipped: number
}

/** 公开下发的上传策略：不含密钥、桶名与私有存储路径 */
export interface FileUploadPolicy {
    maxBytes: number
    allowedMimes: readonly string[]
    allowedExtensions: readonly string[]
    maxPresignExpirySeconds: number
    imageProcessOptionKeys: readonly string[]
    module?: FileModule
}

/** 允许直传的图片、视频与文档扩展名 */
export type FileImageExtension = 'jpg' | 'jpeg' | 'png' | 'gif' | 'bmp' | 'webp'
export type FileVideoExtension = 'mp4' | 'webm' | 'ogg'
export type FileDocumentExtension = 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'ppt' | 'pptx'
export type FileMediaExtension = FileImageExtension | FileVideoExtension
export type FileUploadExtension = FileMediaExtension | FileDocumentExtension

/** 直传凭证请求：md5 为 32 位十六进制摘要，ext 限全局上传白名单 */
export interface FileUploadTokenInput {
    module: FileModule
    md5: string
    ext: FileUploadExtension
    /** 可选声明文件大小，用于签发前按模块策略预检 */
    sizeBytes?: number
}

/** 直传凭证结果：fileKey 为对象路径，uploadUrl 与 token 用于云存储直传 */
export interface FileUploadTokenResult {
    fileKey: string
    uploadUrl: string
    token: string
    ext: FileUploadExtension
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

/** 文件登记入参：直传成功后由服务端登记元数据；文件 URL 由服务端生成，不接受客户端传入 */
export interface FileRecordInput {
    fileName: string
    storageName?: string
    mimeType: string
    sizeBytes: number
    storagePath: string
    /** 内容摘要：与存储路径按内容寻址规则绑定，服务端据此校验路径 */
    md5: string
    module?: FileModule
}

/** 文件登记提交载荷：服务端补齐长期访问 URL 与上传人后写入文件表 */
export interface FileRecordPayload extends FileRecordInput {
    fileUrl: string
    uploaderId: string | null
}

/** 文件用量统计 */
export interface FileUsageResult {
    totalFiles: number
    totalSizeBytes: number
    byModule: Array<{ module: FileModule; fileCount: number; sizeBytes: number }>
}
