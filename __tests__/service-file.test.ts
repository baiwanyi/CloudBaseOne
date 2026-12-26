/**
 * 文件云函数测试：校验 service 文件路由装配、上传凭证与签名链接、Magic Bytes 核验及错误透出。
 * 复用约定：处理器以内存 RPC 与存储桩驱动，不连接数据库与云存储。
 * 关键约束：登记上传人取自会话 uid；请求体 tenantId 不可覆盖服务端身份；越界路径与伪造类型被拒绝。
 */
import { describe, expect, it } from 'vitest'
import type { ServiceRpc } from '../cloudfunctions/service/lib/rpc'
import type { ServiceStorage } from '../cloudfunctions/service/lib/storage'
import type { ServiceScope } from '../cloudfunctions/service/middleware/context'
import type { FileRouteDeps } from '../cloudfunctions/service/routes/file'
import type { FileDetail, FileItem } from '../modules/file/file.contracts'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { ServiceRequestError } from '../cloudfunctions/service/lib/response'
import { StorageOperationError } from '../cloudfunctions/service/lib/storage'
import { createUploadRateGuard } from '../cloudfunctions/service/middleware'
import { createServiceScope } from '../cloudfunctions/service/middleware/context'
import { buildRoutes } from '../cloudfunctions/service/routes'
import { SERVICE_PATHS } from '../cloudfunctions/service/routes/shared'
import { FileEndpoint } from '../modules/file/file.contracts'

const NOW = 1_800_000_000_000
const MD5 = '0123456789abcdef0123456789abcdef'
const STORAGE_PATH = `uploads/1/01/${MD5}.png`

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_IEND = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]

function pngBytes(): Uint8Array {
    const bytes = new Uint8Array(64)
    bytes.set(PNG_HEADER, 0)
    bytes.set(PNG_IEND, 56)
    return bytes
}

const SAMPLE_FILE: FileItem = {
    id: 1,
    fileName: 'a.png',
    storageName: 'file',
    mimeType: 'image/png',
    sizeBytes: 64,
    fileUrl: 'https://cdn.example/uploads/1/01/aaa.png',
    storagePath: STORAGE_PATH,
    md5: null,
    uploaderId: 'uid-1',
    module: 'attachment',
    createdAt: '2026-12-26T00:00:00Z',
    relationCount: 0,
}

const SAMPLE_DETAIL: FileDetail = { ...SAMPLE_FILE, relations: [] }

function createStorage(overrides: Partial<ServiceStorage> = {}): ServiceStorage {
    const bytes = pngBytes()
    return {
        createSignedUploadUrl: async () => ({ signedUrl: 'https://upload.example/signed', token: 'token-1' }),
        createSignedUrl: async (_tenantId, fileKey, expiresIn) =>
            `https://cdn.example/${fileKey}?expires=${expiresIn}`,
        info: async () => bytes.length,
        readObjectHeadTail: async (_tenantId, _fileKey, headLength, tailLength) => ({
            head: bytes.slice(0, headLength),
            tail: bytes.slice(Math.max(0, bytes.length - tailLength)),
            size: bytes.length,
        }),
        remove: async () => undefined,
        ...overrides,
    }
}

function makeDeps(overrides: Partial<FileRouteDeps> = {}): FileRouteDeps {
    return { storage: createStorage(), mediaCdnDomain: null, ...overrides }
}

function makeCtx(rawBody: string): RouteContext<ServiceScope> {
    const scope = createServiceScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/file/list',
        path: '/file/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function findRoute(rpc: ServiceRpc, deps: FileRouteDeps, path: string) {
    const route = buildRoutes(rpc, deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

const RECORD_BODY = {
    fileName: 'a.png',
    mimeType: 'image/png',
    sizeBytes: 64,
    fileUrl: 'https://origin.example/a.png',
    storagePath: STORAGE_PATH,
    module: 'product',
}

describe('文件云函数路由与处理器', () => {
    it('装配 7 条文件 POST 端点且路径与契约一致', () => {
        const routes = buildRoutes({} as ServiceRpc, makeDeps())
        const paths = [
            SERVICE_PATHS.fileList,
            SERVICE_PATHS.fileGet,
            SERVICE_PATHS.fileDelete,
            SERVICE_PATHS.fileRecord,
            SERVICE_PATHS.fileUploadToken,
            SERVICE_PATHS.fileSignedUrl,
            SERVICE_PATHS.fileUsage,
        ]
        expect(paths).toHaveLength(7)
        for (const path of paths) {
            const route = routes.find((item) => item.path === path)
            expect(route?.method).toBe('POST')
            expect(route?.guards?.length).toBe(path === SERVICE_PATHS.fileSignedUrl ? 4 : 5)
        }
        expect(FileEndpoint.LIST).toBe(`/service${SERVICE_PATHS.fileList}`)
        expect(FileEndpoint.GET).toBe(`/service${SERVICE_PATHS.fileGet}`)
        expect(FileEndpoint.DELETE).toBe(`/service${SERVICE_PATHS.fileDelete}`)
        expect(FileEndpoint.RECORD).toBe(`/service${SERVICE_PATHS.fileRecord}`)
        expect(FileEndpoint.UPLOAD_TOKEN).toBe(`/service${SERVICE_PATHS.fileUploadToken}`)
        expect(FileEndpoint.SIGNED_URL).toBe(`/service${SERVICE_PATHS.fileSignedUrl}`)
        expect(FileEndpoint.USAGE).toBe(`/service${SERVICE_PATHS.fileUsage}`)
    })

    it('上传凭证按 MD5 分桶生成路径，忽略请求体 tenantId', async () => {
        let captured: unknown = null
        const storage = createStorage({
            createSignedUploadUrl: async (tenantId, fileKey) => {
                captured = { tenantId, fileKey }
                return { signedUrl: 'https://upload.example/signed', token: 'token-1' }
            },
        })
        const result = await findRoute({} as ServiceRpc, makeDeps({ storage }), SERVICE_PATHS.fileUploadToken).handler(
            makeCtx(JSON.stringify({ module: 'product', md5: MD5.toUpperCase(), ext: 'png', tenantId: 9 })),
        )
        expect(result.status).toBe(200)
        expect(captured).toEqual({ tenantId: 1, fileKey: STORAGE_PATH })
        expect(result.payload.result).toEqual({
            fileKey: STORAGE_PATH,
            uploadUrl: 'https://upload.example/signed',
            token: 'token-1',
            ext: 'png',
        })
        await expect(
            findRoute({} as ServiceRpc, makeDeps(), SERVICE_PATHS.fileUploadToken).handler(
                makeCtx(JSON.stringify({ module: 'product', md5: 'short', ext: 'png' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('公开签名链接匿名可读，文件不存在返回 404，有效期透传', async () => {
        const rpc = {} as ServiceRpc
        rpc.fileGet = async () => SAMPLE_DETAIL
        const deps = makeDeps()
        const urlResult = await findRoute(rpc, deps, SERVICE_PATHS.fileSignedUrl).handler(
            makeCtx(JSON.stringify({ id: 1, expiresInSeconds: 120 })),
        )
        expect(urlResult.status).toBe(200)
        expect(urlResult.payload.result).toEqual({
            url: `https://cdn.example/${STORAGE_PATH}?expires=120`,
            expiresIn: 120,
        })
        rpc.fileGet = async () => null
        const missing = await findRoute(rpc, deps, SERVICE_PATHS.fileSignedUrl).handler(
            makeCtx(JSON.stringify({ id: 5 })),
        )
        expect(missing.status).toBe(404)
        expect(missing.payload.code).toBe('NOT_FOUND')
    })

    it('登记以会话 uid 作为上传人，Magic Bytes 通过后用 CDN 域名拼装地址', async () => {
        const rpc = {} as ServiceRpc
        let recorded: unknown = null
        rpc.fileRecord = async (tenantId, payload) => {
            recorded = { tenantId, payload }
            return SAMPLE_FILE
        }
        const cdnDeps = makeDeps({ mediaCdnDomain: 'https://cdn.example/' })
        const result = await findRoute(rpc, cdnDeps, SERVICE_PATHS.fileRecord).handler(
            makeCtx(JSON.stringify({ ...RECORD_BODY, tenantId: 9, uploaderId: 'evil' })),
        )
        expect(result.status).toBe(200)
        expect(recorded).toEqual({
            tenantId: 1,
            payload: {
                ...RECORD_BODY,
                fileUrl: `https://cdn.example/${STORAGE_PATH}`,
                uploaderId: 'uid-1',
            },
        })
        const plainDeps = makeDeps()
        await findRoute(rpc, plainDeps, SERVICE_PATHS.fileRecord).handler(makeCtx(JSON.stringify(RECORD_BODY)))
        expect(recorded).toEqual({ tenantId: 1, payload: { ...RECORD_BODY, uploaderId: 'uid-1' } })
    })

    it('类型伪装、大小不符、越界路径与存储异常分别归一 400/503 并清理对象', async () => {
        const rpc = {} as ServiceRpc
        let recordCalls = 0
        rpc.fileRecord = async () => {
            recordCalls += 1
            return SAMPLE_FILE
        }
        const removed: string[] = []
        const storage = createStorage({
            remove: async (_tenantId, fileKey) => {
                removed.push(fileKey)
            },
        })
        const deps = makeDeps({ storage })
        await expect(
            findRoute(rpc, deps, SERVICE_PATHS.fileRecord).handler(
                makeCtx(JSON.stringify({ ...RECORD_BODY, mimeType: 'image/jpeg' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'MEDIA_TYPE_UNSUPPORTED' })
        await expect(
            findRoute(rpc, deps, SERVICE_PATHS.fileRecord).handler(
                makeCtx(JSON.stringify({ ...RECORD_BODY, sizeBytes: 128 })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'MEDIA_VERIFY_FAILED' })
        expect(removed).toEqual([STORAGE_PATH, STORAGE_PATH])
        await expect(
            findRoute(rpc, deps, SERVICE_PATHS.fileRecord).handler(
                makeCtx(JSON.stringify({ ...RECORD_BODY, fileUrl: 'ftp://example.com/a.png' })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
        await expect(
            findRoute(rpc, deps, SERVICE_PATHS.fileRecord).handler(
                makeCtx(JSON.stringify({ ...RECORD_BODY, storagePath: `uploads/2/01/${MD5}.png` })),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PATH_FORBIDDEN' })
        const brokenStorage = createStorage({
            info: async () => {
                throw new StorageOperationError('读取文件对象信息', 'STORAGE_OPERATION_FAILED', '不可用')
            },
        })
        await expect(
            findRoute(rpc, makeDeps({ storage: brokenStorage }), SERVICE_PATHS.fileRecord).handler(
                makeCtx(JSON.stringify(RECORD_BODY)),
            ),
        ).rejects.toMatchObject({ status: 503, code: 'STORAGE_UNAVAILABLE' })
        expect(recordCalls).toBe(0)
    })

    it('列表与用量透传租户，引用文件删除以 409 透出', async () => {
        const rpc = {} as ServiceRpc
        let listCaptured: unknown = null
        let usageTenant: number | null = null
        rpc.fileList = async (tenantId, query) => {
            listCaptured = { tenantId, query }
            return { items: [SAMPLE_FILE], total: 1, page: 1, pageSize: 20 }
        }
        rpc.fileUsage = async (tenantId) => {
            usageTenant = tenantId
            return { totalFiles: 1, totalSizeBytes: 64, byModule: [] }
        }
        rpc.fileDelete = async () => {
            throw new ServiceRequestError(409, 'FILE_REFERENCED', '文件存在业务引用，不可删除')
        }
        const deps = makeDeps()
        const listResult = await findRoute(rpc, deps, SERVICE_PATHS.fileList).handler(
            makeCtx(JSON.stringify({ module: 'product', keyword: 'a', tenantId: 9 })),
        )
        expect(listResult.status).toBe(200)
        expect(listCaptured).toEqual({
            tenantId: 1,
            query: { page: 1, pageSize: 20, module: 'product', keyword: 'a' },
        })
        const usageResult = await findRoute(rpc, deps, SERVICE_PATHS.fileUsage).handler(makeCtx('{}'))
        expect(usageResult.status).toBe(200)
        expect(usageTenant).toBe(1)
        await expect(
            findRoute(rpc, deps, SERVICE_PATHS.fileDelete).handler(makeCtx(JSON.stringify({ id: 8 }))),
        ).rejects.toMatchObject({ status: 409, code: 'FILE_REFERENCED' })
    })

    it('上传守卫按 IP 限制 100 次/分钟，超限返回 429', () => {
        const guard = createUploadRateGuard()
        const request = { ...makeCtx('{}').request, clientIp: '198.51.100.77' }
        const scope = createServiceScope({ requestId: 'req-upload-rate', startedAt: NOW })
        for (let index = 0; index < 100; index += 1) {
            guard(request, scope)
        }
        expect(() => guard(request, scope)).toThrow(ServiceRequestError)
    })
})
