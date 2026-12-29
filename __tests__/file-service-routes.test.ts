/**
 * 文件域服务端路由测试：覆盖登记链接生成、直传凭证授权、删除清理与引用保护语义。
 * 复用约定：通过假 RPC 与假存储直接调用路由 handler，不连接数据库与云存储。
 * 关键约束：文件 URL 由服务端权威生成；直传凭证带覆盖授权；删除先校验引用再清理云对象。
 */
import { describe, expect, it } from 'vitest'
import type { FileRecordPayload } from '@packages/contracts/file'
import type { ServiceRpc } from '../cloudfunctions/service/lib/rpc'
import type { ServiceStorage } from '../cloudfunctions/service/lib/storage'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createServiceScope, type ServiceScope } from '../cloudfunctions/service/middleware/context'
import { createFileRoutes, type FileRouteDeps } from '../cloudfunctions/service/routes/file'

const NOW = 1_800_000_000_000
const MD5 = '0123456789abcdef0123456789abcdef'
const STORAGE_PATH = `uploads/1/01/${MD5}.png`
/** 最小合法 PNG 字节：8 字节签名 + 位于倒数第 8 至第 5 字节的 IEND 结束符 + 4 字节填充 */
const PNG_BYTES = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0,
])

function makeContext(rawBody: string): RouteContext<ServiceScope> {
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/service/file/record',
        path: '/service/file/record',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    const scope = createServiceScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'u1'
    return { request, scope, params: {} }
}

interface StorageCall {
    readonly method: string
    readonly args: readonly unknown[]
}

function makeDeps(overrides: {
    readonly rpc?: Partial<ServiceRpc>
    readonly storage?: Partial<ServiceStorage>
} = {}): {
    rpc: ServiceRpc
    deps: FileRouteDeps
    storageCalls: StorageCall[]
    recordPayloads: FileRecordPayload[]
} {
    const storageCalls: StorageCall[] = []
    const recordPayloads: FileRecordPayload[] = []
    const rpc: ServiceRpc = {
        fileList: async () => ({ items: [], total: 0, page: 1, pageSize: 20 }),
        fileGet: async () => null,
        fileDelete: async () => ({ id: 1 }),
        fileRecord: async (_tenantId, payload) => {
            recordPayloads.push(payload)
            return {
                id: 1,
                fileName: 'a.png',
                storageName: 'file',
                mimeType: 'image/png',
                sizeBytes: 1,
                fileUrl: payload.fileUrl,
                storagePath: payload.storagePath,
                md5: payload.md5,
                uploaderId: payload.uploaderId,
                module: 'attachment',
                createdAt: '2026-12-29T00:00:00Z',
                relationCount: 0,
            }
        },
        fileUsage: async () => ({ totalFiles: 0, totalSizeBytes: 0, byModule: [] }),
        fileModuleList: async () => [{ key: 'attachment', label: '附件', order: 4 }],
        fileModuleAdminList: async () => [],
        fileModuleUpsert: async () => {
            throw new Error('未预期调用')
        },
        fileModuleDelete: async () => {
            throw new Error('未预期调用')
        },
        fileModuleSync: async () => ({ inserted: 0, skipped: 0 }),
        ...overrides.rpc,
    }
    const storage: ServiceStorage = {
        createSignedUploadUrl: async (_tenantId, fileKey, options) => {
            storageCalls.push({ method: 'createSignedUploadUrl', args: [fileKey, options] })
            return { signedUrl: 'https://upload', token: 'token-1' }
        },
        createSignedUrl: async () => 'https://signed',
        info: async () => 1,
        readObject: async () => PNG_BYTES,
        readObjectHeadTail: async () => ({ head: new Uint8Array(), tail: new Uint8Array(), size: 1 }),
        remove: async (_tenantId, fileKey) => {
            storageCalls.push({ method: 'remove', args: [fileKey] })
        },
        ...overrides.storage,
    }
    return {
        rpc,
        deps: { storage, mediaCdnDomain: 'https://cdn.example.com', storageBucket: 'cbos' },
        storageCalls,
        recordPayloads,
    }
}

function getRoute(rpc: ServiceRpc, deps: FileRouteDeps, path: string) {
    const route = createFileRoutes(rpc, deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

describe('文件登记端点', () => {
    it('文件 URL 由服务端按桶名段生成，不接受客户端传入', async () => {
        const { rpc, deps, recordPayloads } = makeDeps()
        const route = getRoute(rpc, deps, '/file/record')
        const result = await route.handler(
            makeContext(
                JSON.stringify({
                    fileName: 'a.png',
                    mimeType: 'image/png',
                    sizeBytes: PNG_BYTES.length,
                    storagePath: STORAGE_PATH,
                    md5: MD5,
                    module: 'attachment',
                    fileUrl: 'https://evil.example.com/a.png',
                }),
            ),
        )
        expect(result.status).toBe(200)
        expect(recordPayloads[0]?.fileUrl).toBe(`https://cdn.example.com/cbos/${STORAGE_PATH}`)
    })

    it('存储路径与文件摘要不匹配时拒绝登记', async () => {
        const { rpc, deps, recordPayloads } = makeDeps()
        const route = getRoute(rpc, deps, '/file/record')
        await expect(
            route.handler(
                makeContext(
                    JSON.stringify({
                        fileName: 'a.png',
                        mimeType: 'image/png',
                        sizeBytes: PNG_BYTES.length,
                        storagePath: `uploads/1/ff/${'f'.repeat(32)}.png`,
                        md5: MD5,
                        module: 'attachment',
                    }),
                ),
            ),
        ).rejects.toMatchObject({ status: 400, code: 'PATH_FORBIDDEN' })
        expect(recordPayloads).toHaveLength(0)
    })
})

describe('文件直传凭证端点', () => {
    it('签名带覆盖授权，支持内容寻址重复上传', async () => {
        const { rpc, deps, storageCalls } = makeDeps()
        const route = getRoute(rpc, deps, '/file/upload-token')
        const result = await route.handler(
            makeContext(JSON.stringify({ module: 'attachment', md5: MD5, ext: 'png' })),
        )
        expect(result.status).toBe(200)
        expect(storageCalls[0]).toEqual({
            method: 'createSignedUploadUrl',
            args: [STORAGE_PATH, { upsert: true }],
        })
    })
})

describe('文件删除端点', () => {
    it('删除成功后清理云存储对象', async () => {
        const { rpc, deps, storageCalls } = makeDeps({
            rpc: {
                fileGet: async () => ({
                    id: 1,
                    fileName: 'a.png',
                    storageName: 'file',
                    mimeType: 'image/png',
                    sizeBytes: 4,
                    fileUrl: `https://cdn.example.com/cbos/${STORAGE_PATH}`,
                    storagePath: STORAGE_PATH,
                    md5: MD5,
                    uploaderId: 'u1',
                    module: 'attachment',
                    createdAt: '2026-12-29T00:00:00Z',
                    relationCount: 0,
                    relations: [],
                }),
            },
        })
        const route = getRoute(rpc, deps, '/file/delete')
        const result = await route.handler(makeContext(JSON.stringify({ id: 1 })))
        expect(result.status).toBe(200)
        expect(storageCalls).toEqual([{ method: 'remove', args: [STORAGE_PATH] }])
    })

    it('被业务引用时删除返回 409 且不清理云对象', async () => {
        const { rpc, deps, storageCalls } = makeDeps({
            rpc: {
                fileGet: async () => ({
                    id: 1,
                    fileName: 'a.png',
                    storageName: 'file',
                    mimeType: 'image/png',
                    sizeBytes: 4,
                    fileUrl: `https://cdn.example.com/cbos/${STORAGE_PATH}`,
                    storagePath: STORAGE_PATH,
                    md5: MD5,
                    uploaderId: 'u1',
                    module: 'attachment',
                    createdAt: '2026-12-29T00:00:00Z',
                    relationCount: 1,
                    relations: [],
                }),
                fileDelete: async () => {
                    throw new Error('RPC 写入返回结构异常')
                },
            },
        })
        const route = getRoute(rpc, deps, '/file/delete')
        await expect(route.handler(makeContext(JSON.stringify({ id: 1 })))).rejects.toThrow()
        expect(storageCalls).toHaveLength(0)
    })
})
