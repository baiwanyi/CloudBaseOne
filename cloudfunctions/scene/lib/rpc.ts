/**
 * 场景值分销与接龙收款 RPC 端口：把 场景值分销与接龙收款域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 product 同构；写入错误转 SceneRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { SceneRequestError } from './response'
import type {
    SceneCodeResolveResult,
    SceneCodeType,
    SceneProductItem,
    SceneProductUpsertInput,
    PublicScenePriceResult,
    PublicSceneProductItem,
} from '../../../modules/scene/scene.contracts'
import type { SceneFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    VALIDATION: 400,
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new SceneRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

export interface SceneIdentityResult {
    readonly item: SceneCodeResolveResult
    readonly customerId: number
    readonly sceneToken: string
    readonly expiresAt: string
}

export interface SceneTokenResult {
    readonly customerId: number
    readonly sceneCode: string
    readonly openid: string
    readonly expiresAt: string
}

export interface ScenePrefetchBundle {
    readonly version: string
    readonly categories: unknown[]
    readonly products: unknown
    readonly scene: unknown
    readonly cartCount: number
    readonly userInfo: unknown
    readonly notifications: unknown[]
    readonly configs: unknown[]
    readonly banners: unknown[]
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface SceneRpc {
    sceneProductList(tenantId: number, sceneId: number | null): Promise<SceneProductItem[]>
    sceneProductUpsert(tenantId: number, payload: SceneProductUpsertInput): Promise<{ id: number }>
    sceneProductDelete(tenantId: number, id: number): Promise<{ id: number }>
    publicProducts(tenantId: number, sceneId: number): Promise<PublicSceneProductItem[]>
    publicResolve(tenantId: number, sceneId: number, spuId: number): Promise<PublicScenePriceResult | null>
    publicCodeResolve(code: string): Promise<SceneCodeResolveResult | null>
    identityResolve(code: string, openid: string, tenantId: number): Promise<SceneIdentityResult | null>
    tokenVerify(tenantId: number, sceneToken: string, openid: string): Promise<SceneTokenResult | null>
    prefetchBundle(
        tenantId: number,
        sceneCode: string,
        customerId: number | null,
        modules: readonly string[],
    ): Promise<ScenePrefetchBundle>
}

const SCENE_CODE_TYPES: readonly SceneCodeType[] = [
    'MERCHANT_HOME',
    'CUSTOMER_QUOTE',
    'AGENT_SCENE',
    'COLLECTION',
    'MALL',
]

function isSceneCodeType(value: unknown): value is SceneCodeType {
    return typeof value === 'string' && (SCENE_CODE_TYPES as readonly string[]).includes(value)
}

function parseSceneCodeItem(item: unknown, fallbackCode: string): SceneCodeResolveResult | null {
    if (!isRecord(item)) return null
    const codeType = item['codeType']
    const tenantId = item['tenantId']
    if (!isSceneCodeType(codeType) || typeof tenantId !== 'number') return null
    const storeId = item['storeId']
    const bizId = item['bizId']
    const resolvedCode = item['code']
    return {
        code: typeof resolvedCode === 'string' && resolvedCode.length > 0 ? resolvedCode : fallbackCode,
        codeType,
        tenantId,
        storeId: typeof storeId === 'number' ? storeId : null,
        bizId: typeof bizId === 'number' ? bizId : null,
    }
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: SceneFunctionConfig): SceneRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as TData
    }
    const readNullable = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData | null> => {
        const value = await call(fn, args)
        return (value === null || value === undefined ? null : value) as TData | null
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        publicProducts: (tenantId, sceneId) =>
            read('scene_public_products', { p_tenant_id: tenantId, p_scene_id: sceneId }),
        publicResolve: (tenantId, sceneId, spuId) =>
            readNullable('scene_public_resolve', {
                p_tenant_id: tenantId,
                p_scene_id: sceneId,
                p_spu_id: spuId,
            }),
        publicCodeResolve: async (code) => {
            const value = await call('scene_code_resolve', { p_code: code })
            const item = Array.isArray(value) ? (value[0] ?? null) : value
            return parseSceneCodeItem(item, code)
        },
        identityResolve: async (code, openid, tenantId) => {
            const value = await readNullable<unknown>('scene_customer_identity', {
                p_code: code,
                p_openid: openid,
                p_tenant_id: tenantId,
            })
            if (!isRecord(value)) return null
            const item = parseSceneCodeItem(value['item'], code)
            const customerId = value['customerId']
            const sceneToken = value['sceneToken']
            const expiresAt = value['expiresAt']
            if (item === null || typeof customerId !== 'number' || typeof sceneToken !== 'string' || typeof expiresAt !== 'string') {
                return null
            }
            return { item, customerId, sceneToken, expiresAt }
        },
        tokenVerify: async (tenantId, sceneToken, openid) => {
            const value = await readNullable<unknown>('scene_token_verify', {
                p_tenant_id: tenantId,
                p_scene_token: sceneToken,
                p_openid: openid,
            })
            if (!isRecord(value)) return null
            const customerId = value['customerId']
            const sceneCode = value['sceneCode']
            const tokenOpenid = value['openid']
            const expiresAt = value['expiresAt']
            if (
                typeof customerId !== 'number' ||
                typeof sceneCode !== 'string' ||
                typeof tokenOpenid !== 'string' ||
                typeof expiresAt !== 'string'
            ) {
                return null
            }
            return { customerId, sceneCode, openid: tokenOpenid, expiresAt }
        },
        prefetchBundle: (tenantId, sceneCode, customerId, modules) =>
            read('mall_prefetch_bundle', {
                p_tenant_id: tenantId,
                p_scene_code: sceneCode,
                p_customer_id: customerId,
                p_modules: [...modules],
            }),
        sceneProductList: (tenantId, sceneId) =>
            read('scene_product_list', { p_tenant_id: tenantId, p_scene_id: sceneId }),
        sceneProductUpsert: (tenantId, payload) =>
            write('scene_product_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        sceneProductDelete: (tenantId, id) => write('scene_product_delete', { p_tenant_id: tenantId, p_id: id }),
    }
}
