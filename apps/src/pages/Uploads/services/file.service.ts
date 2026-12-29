/**
 * 文件模块服务层：封装文件列表、详情、删除、登记、直传凭证、签名链接、用量与公开模块目录调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /service 端点，响应已由 V4 包络解包。
 * 关键约束：上传人、租户与引用关系由服务端推导，前端不传 tenantId/uploaderId；模块目录与策略只读下发。
 */
import { requestWithTenant, type ServiceRequestOptions } from '@apps/utils'
import type {
    FileDetail,
    FileItem,
    FileListInput,
    FileListResult,
    FileModuleOption,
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
    list: (input: FileListInput, options?: ServiceRequestOptions): Promise<FileListResult> =>
        call('/file/list', input, options),
    get: (id: number, options?: ServiceRequestOptions): Promise<FileDetail> => call('/file/get', { id }, options),
    remove: (id: number): Promise<{ id: number }> => call('/file/delete', { id }),
    record: (input: FileRecordInput): Promise<FileItem> => call('/file/record', input),
    uploadToken: (input: FileUploadTokenInput): Promise<FileUploadTokenResult> => call('/file/upload-token', input),
    signedUrl: (input: FileSignedUrlInput): Promise<FileSignedUrlResult> => call('/file/signed-url', input),
    usage: (signal?: AbortSignal): Promise<FileUsageResult> => call('/file/usage', {}, { signal }),
    modules: (options?: ServiceRequestOptions): Promise<{ items: FileModuleOption[] }> =>
        call('/file/modules', {}, options),
    uploadPolicy: (module?: FileModuleOption['key'], options?: ServiceRequestOptions): Promise<FileUploadPolicy> =>
        call('/file/upload-policy', module === undefined ? {} : { module }, options),
}
