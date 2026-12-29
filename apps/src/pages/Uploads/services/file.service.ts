/**
 * 文件模块服务层：封装文件列表、详情、删除、登记、直传凭证、签名链接、用量、公开目录与模块目录管理调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /service 端点，响应已由 V4 包络解包。
 * 关键约束：上传人、租户与引用关系由服务端推导，前端不传 tenantId/uploaderId；模块目录与策略只读下发，管理写操作仅携带目录字段。
 */
import { requestWithTenant, type ServiceRequestOptions } from '@apps/utils'
import type {
    FileDetail,
    FileItem,
    FileListInput,
    FileListResult,
    FileModuleAdminItem,
    FileModuleDefinition,
    FileModuleOption,
    FileModuleSyncResult,
    FileModuleUpsertInput,
    FileRecordInput,
    FileSignedUrlInput,
    FileSignedUrlResult,
    FileUploadPolicy,
    FileUploadTokenInput,
    FileUploadTokenResult,
    FileUsageResult,
} from '@packages/contracts'

function call<TData>(path: string, body: object = {}, options?: ServiceRequestOptions): Promise<TData> {
    return requestWithTenant<TData>('/service', path, Object.fromEntries(Object.entries(body)), options)
}

export const fileService = {
    list: (input: FileListInput): Promise<FileListResult> => call('/file/list', input),
    get: (id: number): Promise<FileDetail> => call('/file/get', { id }),
    remove: (id: number): Promise<{ id: number }> => call('/file/delete', { id }),
    record: (input: FileRecordInput): Promise<FileItem> => call('/file/record', input),
    uploadToken: (input: FileUploadTokenInput): Promise<FileUploadTokenResult> => call('/file/upload-token', input),
    signedUrl: (input: FileSignedUrlInput): Promise<FileSignedUrlResult> => call('/file/signed-url', input),
    usage: (signal?: AbortSignal): Promise<FileUsageResult> => call('/file/usage', {}, { signal }),
    modules: (): Promise<{ items: FileModuleOption[] }> => call('/file/modules'),
    uploadPolicy: (module?: FileModuleOption['key']): Promise<FileUploadPolicy> =>
        call('/file/upload-policy', module === undefined ? {} : { module }),
    moduleAdminList: (): Promise<{ items: FileModuleAdminItem[] }> => call('/admin/file-module/list'),
    moduleUpsert: (input: FileModuleUpsertInput): Promise<{ item: FileModuleAdminItem }> =>
        call('/admin/file-module/upsert', input),
    moduleDelete: (key: string): Promise<{ key: string }> => call('/admin/file-module/delete', { key }),
    moduleSync: (modules: readonly FileModuleDefinition[]): Promise<FileModuleSyncResult> =>
        call('/admin/file-module/sync', { modules }),
}
