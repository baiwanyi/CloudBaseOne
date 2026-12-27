/**
 * 文件模块服务层：封装文件列表、详情、删除、登记、直传凭证、签名链接与用量调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /service 端点，响应已由 V4 包络解包。
 * 关键约束：上传人、租户与引用关系由服务端推导，前端不传 tenantId/uploaderId。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    FileDetail,
    FileListInput,
    FileListResult,
    FileRecordInput,
    FileSignedUrlInput,
    FileSignedUrlResult,
    FileUploadTokenInput,
    FileUploadTokenResult,
    FileUsageResult, FileItem
} from '@packages/contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/service', path, Object.fromEntries(Object.entries(body)))
}

export const fileService = {
    list: (input: FileListInput): Promise<FileListResult> => call('/file/list', input),
    get: (id: number): Promise<FileDetail> => call('/file/get', { id }),
    remove: (id: number): Promise<{ id: number }> => call('/file/delete', { id }),
    record: (input: FileRecordInput): Promise<FileItem> => call('/file/record', input),
    uploadToken: (input: FileUploadTokenInput): Promise<FileUploadTokenResult> => call('/file/upload-token', input),
    signedUrl: (input: FileSignedUrlInput): Promise<FileSignedUrlResult> => call('/file/signed-url', input),
    usage: (): Promise<FileUsageResult> => call('/file/usage'),
}
