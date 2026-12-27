/**
 * 阶段 1 门禁验收测试：校验云函数 V4 包络与安全头、租户表 RLS 静态覆盖、金额列类型与跨租户入参隔离。
 * 复用约定：直接读取仓库文件并驱动云函数处理器（内存 RPC 桩），不连接数据库、不启 HTTP。
 * 关键约束：任何含 tenant_id 的 schema 表须出现在 RLS 启用与 tenant_isolation 策略清单；
 * 管理处理器必须忽略请求体中的 tenantId，租户仅取自身份。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_PERMISSIONS } from '@packages/contracts/permission'
import type { MemberRpc } from '../cloudfunctions/member/lib/rpc'
import type { MemberScope } from '../cloudfunctions/member/middleware/context'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { OrderScope } from '../cloudfunctions/order/middleware/context'
import type { ProductRpc } from '../cloudfunctions/product/lib/rpc'
import type { ProductScope } from '../cloudfunctions/product/middleware/context'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createMemberScope } from '../cloudfunctions/member/middleware/context'
import { buildRoutes as buildMemberRoutes } from '../cloudfunctions/member/routes'
import { MEMBER_PATHS } from '../cloudfunctions/member/routes/shared'
import { createOrderScope } from '../cloudfunctions/order/middleware/context'
import { buildRoutes as buildOrderRoutes } from '../cloudfunctions/order/routes'
import { ORDER_PATHS } from '../cloudfunctions/order/routes/shared'
import { createProductScope } from '../cloudfunctions/product/middleware/context'
import { buildRoutes as buildProductRoutes } from '../cloudfunctions/product/routes'
import { PRODUCT_PATHS } from '../cloudfunctions/product/routes/shared'

const ROOT = process.cwd()
const NOW = 1_800_000_000_000

const read = (relativePath: string): string => readFileSync(resolve(ROOT, relativePath), 'utf8')

/** 收集底座与 modules/<套件>/[<小模块>/]database/schema 下的 schema 文件 */
function collectSchemaSqlFiles(): string[] {
    const files = readdirSync(resolve(ROOT, 'packages/database/schema'))
        .filter((name) => name.endsWith('.sql'))
        .map((name) => `packages/database/schema/${name}`)
    const dirs = [resolve(ROOT, 'modules')]
    while (dirs.length > 0) {
        const dir = dirs.pop() ?? ''
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue
            const full = resolve(dir, entry.name)
            const schemaDir = resolve(full, 'database', 'schema')
            if (existsSync(schemaDir)) {
                for (const name of readdirSync(schemaDir)) {
                    if (name.endsWith('.sql')) {
                        files.push(`${relative(ROOT, schemaDir).split('\\').join('/')}/${name}`)
                    }
                }
            }
            dirs.push(full)
        }
    }
    return files
}

interface HttpFunctionSource {
    readonly dir: string
    readonly config: string
    readonly index: string
    readonly response: string
}

function collectHttpFunctions(): HttpFunctionSource[] {
    return readdirSync(resolve(ROOT, 'cloudfunctions'))
        .filter((dir) => existsSync(resolve(ROOT, 'cloudfunctions', dir, 'function.config.ts')))
        .map((dir) => {
            const responsePath = resolve(ROOT, 'cloudfunctions', dir, 'lib', 'response.ts')
            return {
                dir,
                config: read(`cloudfunctions/${dir}/function.config.ts`),
                index: read(`cloudfunctions/${dir}/index.ts`),
                response: existsSync(responsePath) ? read(`cloudfunctions/${dir}/lib/response.ts`) : '',
            }
        })
        .filter((item) => item.config.includes("type: 'http'"))
}

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/list',
        path: '/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeProductCtx(rawBody: string): RouteContext<ProductScope> {
    const scope = createProductScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

function makeOrderCtx(rawBody: string): RouteContext<OrderScope> {
    const scope = createOrderScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

function makeMemberCtx(rawBody: string): RouteContext<MemberScope> {
    const scope = createMemberScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    scope.operator = 'uid-1'
    return { request: makeRequest(rawBody), scope, params: {} }
}

describe('阶段 1 门禁：云函数入口与包络', () => {
    it('全部 HTTP 函数声明同名配置、挂载同名路径并统一 V4 包络、安全头与完成日志', () => {
        const functions = collectHttpFunctions()
        expect(functions.length).toBeGreaterThanOrEqual(10)
        for (const fn of functions) {
            expect(fn.config).toContain(`name: '${fn.dir}'`)
            expect(fn.config).toContain(`path: '/${fn.dir}'`)
            expect(fn.config).toContain('envKeys:')
            expect(fn.index).toContain('API_SECURITY_HEADERS')
            expect(fn.index).toContain('withRequestIdHeader')
            expect(fn.index).toContain('createRequestId')
            expect(fn.index).toContain('normalizeError')
            expect(fn.index).toContain('shouldAwaitCompletion: true')
            expect(fn.response).toContain('okResponse')
            expect(fn.response).toContain('failResponse')
        }
    })

    it('会话权限守卫的权限码均经常量传入而非字符串字面量', () => {
        for (const dir of readdirSync(resolve(ROOT, 'cloudfunctions'))) {
            const sharedPath = resolve(ROOT, 'cloudfunctions', dir, 'routes', 'shared.ts')
            if (!existsSync(sharedPath)) continue
            const source = read(`cloudfunctions/${dir}/routes/shared.ts`)
            expect(source).not.toMatch(/createSessionGuard\(\s*['"]/u)
            expect(source).not.toMatch(/adminGuards\(\s*['"]/u)
        }
    })
})

describe('阶段 1 门禁：RLS 与金额类型', () => {
    it('全部含 tenant_id 的业务表在 schema 中启用 RLS 并具备 tenant_isolation 策略', () => {
        const files = collectSchemaSqlFiles()
        expect(files.length).toBeGreaterThanOrEqual(20)
        const tenantTables = new Set<string>()
        const arrayTables = new Set<string>()
        const enabledTables = new Set<string>()
        const forcedTables = new Set<string>()
        const policyTables = new Set<string>()
        for (const file of files) {
            const sql = read(file)
            for (const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(?:cbos\.)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\);/giu)) {
                if (match[2].includes('tenant_id')) tenantTables.add(match[1])
            }
            for (const match of sql.matchAll(/FOREACH\s+tbl\s+IN\s+ARRAY\s+ARRAY\[([\s\S]*?)\]\s+LOOP/giu)) {
                for (const quoted of match[1].matchAll(/'([a-z_][a-z0-9_]*)'/giu)) arrayTables.add(quoted[1])
                expect(sql).toContain('CREATE POLICY tenant_isolation ON cbos.%I')
            }
            for (const match of sql.matchAll(/ALTER TABLE\s+(?:cbos\.)?([a-z_][a-z0-9_]*)\s+ENABLE ROW LEVEL SECURITY/giu)) {
                enabledTables.add(match[1])
            }
            for (const match of sql.matchAll(/ALTER TABLE\s+(?:cbos\.)?([a-z_][a-z0-9_]*)\s+FORCE ROW LEVEL SECURITY/giu)) {
                forcedTables.add(match[1])
            }
            for (const match of sql.matchAll(/CREATE POLICY\s+tenant_isolation\s+ON\s+(?:cbos\.)?([a-z_][a-z0-9_]*)/giu)) {
                policyTables.add(match[1])
            }
        }
        expect(tenantTables.size).toBeGreaterThanOrEqual(40)
        const missing = [...tenantTables].filter(
            (table) =>
                !arrayTables.has(table) &&
                !(enabledTables.has(table) && forcedTables.has(table) && policyTables.has(table)),
        )
        expect(missing).toEqual([])
    })

    it('旧媒体表、RPC 与引用触发器已由 0075 迁移退役，文件域接管媒体存储', () => {
        const retire = read('packages/database/migrations/0075_retire_legacy_media.sql')
        expect(retire).toContain('DROP TRIGGER IF EXISTS trg_post_upload_relations ON cbos.posts;')
        expect(retire).toContain('DROP FUNCTION IF EXISTS public.content_media_orphan_check(bigint, text[]);')
        expect(retire).toContain('DROP TABLE IF EXISTS cbos.upload_relations;')
        expect(retire).toContain('DROP TABLE IF EXISTS cbos.uploadmeta;')
        expect(retire).toContain('DROP TABLE IF EXISTS cbos.uploads;')
        const domain = read('packages/database/schema/0002_content_domain.sql')
        expect(domain).not.toContain('CREATE TABLE IF NOT EXISTS cbos.uploads')
        expect(domain).not.toContain('CREATE TABLE IF NOT EXISTS cbos.uploadmeta')
        expect(domain).not.toContain('CREATE TABLE IF NOT EXISTS cbos.upload_relations')
        const rpc = read('packages/database/schema/0005_content_rpc.sql')
        expect(rpc).not.toContain('public.content_media_')
        expect(rpc).not.toContain('trg_post_upload_relations')
        expect(rpc).toContain('public.content_public_list')
    })

    it('业务表金额列一律 BIGINT 整数分，numeric 仅用于比率列', () => {
        const numericColumns: Array<{ table: string; column: string }> = []
        for (const file of collectSchemaSqlFiles()) {
            const sql = read(file)
            for (const match of sql.matchAll(/CREATE TABLE IF NOT EXISTS\s+(?:cbos\.)?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\);/giu)) {
                for (const line of match[2].split('\n')) {
                    const column = /^\s*([a-z_][a-z0-9_]*)\s+(?:NUMERIC|DECIMAL)\b/iu.exec(line)
                    if (column !== null) numericColumns.push({ table: match[1], column: column[1] })
                }
            }
        }
        expect(numericColumns.length).toBeGreaterThanOrEqual(4)
        for (const item of numericColumns) {
            expect(['commission_rate', 'discount_rate', 'point_rate']).toContain(item.column)
        }
        expect(read('modules/mall/product/database/schema/0007_product_domain.sql')).toMatch(/suggest_price_cents\s+BIGINT/u)
        expect(read('modules/mall/member/database/schema/0014_member_domain.sql')).toMatch(/balance_cents\s+BIGINT/u)
        expect(read('modules/mall/member/database/schema/0014_member_domain.sql')).toMatch(/bonus_balance_cents\s+BIGINT/u)
    })

    it('模块契约中的权限码均登记在全局权限码表', () => {
        const files = readdirSync(resolve(ROOT, 'cloudfunctions')).flatMap((fnName) => {
            const dir = resolve(ROOT, 'cloudfunctions', fnName)
            return readdirSync(dir)
                .filter((name) => name.endsWith('.contracts.ts'))
                .map((name) => `cloudfunctions/${fnName}/${name}`)
        })
        const found: string[] = []
        for (const file of files) {
            for (const block of read(file).matchAll(/const\s+\w+Permission\s*=\s*\{([\s\S]*?)\}\s*as const/giu)) {
                for (const quoted of block[1].matchAll(/'([a-z]+:[a-z]+)'/gu)) found.push(quoted[1])
            }
        }
        expect(found.length).toBeGreaterThanOrEqual(12)
        for (const permission of found) expect(ALL_PERMISSIONS).toContain(permission)
    })
})

describe('阶段 1 门禁：跨租户入参隔离', () => {
    it('商品与订单列表忽略请求体 tenantId，仅使用身份租户', async () => {
        const productRpc = {} as ProductRpc
        let productTenant: number | null = null
        let productQuery: unknown = null
        productRpc.productList = async (tenantId, query) => {
            productTenant = tenantId
            productQuery = { ...query }
            return { items: [], total: 0, page: 1, pageSize: 20 }
        }
        const productRoute = buildProductRoutes(productRpc).find((item) => item.path === PRODUCT_PATHS.productsList)
        if (productRoute === undefined) throw new Error('缺少商品列表路由')
        const productResult = await productRoute.handler(
            makeProductCtx(JSON.stringify({ tenantId: 2, page: 1, pageSize: 20 })),
        )
        expect(productResult.status).toBe(200)
        expect(productTenant).toBe(1)
        expect(productQuery).not.toHaveProperty('tenantId')

        const orderRpc = {} as OrderRpc
        let orderTenant: number | null = null
        let orderQuery: unknown = null
        orderRpc.orderList = async (tenantId, query) => {
            orderTenant = tenantId
            orderQuery = { ...query }
            return { items: [], total: 0, page: 1, pageSize: 20 }
        }
        const orderRoute = buildOrderRoutes(orderRpc).find((item) => item.path === ORDER_PATHS.ordersList)
        if (orderRoute === undefined) throw new Error('缺少订单列表路由')
        const orderResult = await orderRoute.handler(
            makeOrderCtx(JSON.stringify({ tenantId: 2, page: 1, pageSize: 20 })),
        )
        expect(orderResult.status).toBe(200)
        expect(orderTenant).toBe(1)
        expect(orderQuery).not.toHaveProperty('tenantId')
    })

    it('会员列表忽略请求体 tenantId，仅使用身份租户', async () => {
        const memberRpc = {} as MemberRpc
        let memberTenant: number | null = null
        memberRpc.customerList = async (tenantId) => {
            memberTenant = tenantId
            return { total: 0, list: [] }
        }
        const memberRoute = buildMemberRoutes(memberRpc).find((item) => item.path === MEMBER_PATHS.membersList)
        if (memberRoute === undefined) throw new Error('缺少会员列表路由')
        const result = await memberRoute.handler(
            makeMemberCtx(JSON.stringify({ tenantId: 2, keyword: '', page: 1, pageSize: 20 })),
        )
        expect(result.status).toBe(200)
        expect(memberTenant).toBe(1)
    })
})
