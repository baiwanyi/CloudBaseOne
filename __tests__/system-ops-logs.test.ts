/**
 * 运维日志服务测试：覆盖查询参数解析、导出确认、列表/详情映射与 CSV 导出审计。
 * 复用约定：注入内存 SystemOpsRpc 桩，不连接数据库与网络；请求对象为最小 GET 事件。
 * 关键约束：导出必须显式确认、上限 10000 行并写入审计；非法 ID/参数归一 400，缺失详情归一 404。
 */
import { describe, expect, it } from 'vitest'
import type { OperationLogDetailDto, OperationLogDto } from '@packages/contracts'
import type { OperationLogQuery, SystemOpsRpc } from '../cloudfunctions/system/lib/ops-rpc'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import {
    exportSystemLogsCsv,
    listSystemLogs,
    parseSystemLogExportQuery,
    parseSystemLogQuery,
    readSystemLogDetail,
} from '../cloudfunctions/system/lib/log.service'
import { SystemRequestError } from '../cloudfunctions/system/lib/response'

const NOW = 1_800_000_000_000

const ITEM: OperationLogDto = {
    id: 1,
    type: 'operation',
    userId: 'u1',
    userName: '张三',
    module: 'product',
    action: 'product.update',
    targetId: '12',
    apiMethod: 'POST',
    apiPath: '/product/update',
    pageUrl: null,
    ip: '1.2.3.4',
    message: '更新商品',
    createdAt: '2026-12-26T00:00:00Z',
}

const DETAIL: OperationLogDetailDto = {
    ...ITEM,
    beforeJson: { title: '旧', password: '***' },
    afterJson: { title: '新' },
}

function makeRequest(query: Record<string, string>): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'GET',
        rawPath: '/logs',
        path: '/logs',
        headers: {},
        query,
        rawBody: '',
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function createRpc(
    items: readonly OperationLogDto[] = [ITEM],
): { rpc: SystemOpsRpc; listCalls: OperationLogQuery[]; audits: unknown[] } {
    const listCalls: OperationLogQuery[] = []
    const audits: unknown[] = []
    const rpc: SystemOpsRpc = {
        operationLogList: async (_tenantId, query) => {
            listCalls.push(query)
            return { total: items.length, page: query.page, pageSize: query.pageSize, items }
        },
        operationLogGet: async () => DETAIL,
        logExportAuditCreate: async (tenantId, operatorId, filter, rowCount) => {
            audits.push({ tenantId, operatorId, filter, rowCount })
        },
    }
    return { rpc, listCalls, audits }
}

describe('运维日志查询参数解析', () => {
    it('默认分页并支持类型、关键词、IP、用户与起止时间', () => {
        expect(parseSystemLogQuery(makeRequest({}))).toEqual({ page: 1, pageSize: 20 })
        const filter = parseSystemLogQuery(
            makeRequest({
                type: 'error',
                keyword: '商品',
                ip: '1.2.3.4',
                userId: 'u1',
                startDate: '2026-12-01',
                endDate: '2026-12-02',
                page: '2',
                pageSize: '50',
            }),
        )
        expect(filter).toMatchObject({
            type: 'error',
            keyword: '商品',
            ip: '1.2.3.4',
            userId: 'u1',
            page: 2,
            pageSize: 50,
        })
        expect(filter.fromTime).toBe(Date.parse('2026-12-01'))
        expect(filter.toTime).toBe(Date.parse('2026-12-02'))
    })

    it('非法类型与非法时间返回 400，导出缺少确认标记返回 CONFIRM_REQUIRED', () => {
        expect(() => parseSystemLogQuery(makeRequest({ type: 'bad' }))).toThrow(SystemRequestError)
        expect(() => parseSystemLogQuery(makeRequest({ startDate: 'not-a-date' }))).toThrow(SystemRequestError)
        expect(() => parseSystemLogExportQuery(makeRequest({}))).toThrow(SystemRequestError)
        try {
            parseSystemLogExportQuery(makeRequest({}))
        } catch (error) {
            expect(error).toBeInstanceOf(SystemRequestError)
            expect((error as SystemRequestError).code).toBe('CONFIRM_REQUIRED')
        }
        expect(parseSystemLogExportQuery(makeRequest({ confirmed: 'true', type: 'operation' }))).toMatchObject({
            type: 'operation',
            page: 1,
            pageSize: 20,
        })
    })
})

describe('运维日志列表、详情与导出', () => {
    it('列表透传筛选条件并映射为契约结果', async () => {
        const { rpc, listCalls } = createRpc()
        const filter = {
            type: 'operation' as const,
            keyword: 'x',
            ip: '1.2.3.4',
            fromTime: 1000,
            toTime: 2000,
            page: 2,
            pageSize: 10,
        }
        const result = await listSystemLogs(filter, rpc)
        expect(listCalls[0]).toEqual(filter)
        expect(result).toEqual({ list: [ITEM], total: 1, page: 2, pageSize: 10 })
    })

    it('详情校验 ID、缺失返回 404，存在时返回脱敏 Diff', async () => {
        const { rpc } = createRpc()
        await expect(readSystemLogDetail('abc', rpc)).rejects.toMatchObject({
            status: 400,
            code: 'PARAMS_INVALID',
        })
        await expect(readSystemLogDetail('0', rpc)).rejects.toMatchObject({
            status: 400,
            code: 'PARAMS_INVALID',
        })
        const missingRpc: SystemOpsRpc = { ...rpc, operationLogGet: async () => null }
        await expect(readSystemLogDetail('5', missingRpc)).rejects.toMatchObject({
            status: 404,
            code: 'NOT_FOUND',
        })
        await expect(readSystemLogDetail('5', rpc)).resolves.toEqual(DETAIL)
    })

    it('导出按 10000 行上限取数、写入审计并输出防注入 CSV', async () => {
        const listCalls: OperationLogQuery[] = []
        const audits: unknown[] = []
        const rpc: SystemOpsRpc = {
            operationLogList: async (_tenantId, query) => {
                listCalls.push(query)
                return {
                    total: 1,
                    page: 1,
                    pageSize: query.pageSize,
                    items: [{ ...ITEM, message: '=1+1, "x"' }],
                }
            },
            operationLogGet: async () => DETAIL,
            logExportAuditCreate: async (tenantId, operatorId, filter, rowCount) => {
                audits.push({ tenantId, operatorId, filter, rowCount })
            },
        }
        const result = await exportSystemLogsCsv(
            { type: 'error', keyword: 'kw', fromTime: 100, toTime: 200, page: 3, pageSize: 20 },
            'u1',
            rpc,
        )
        expect(listCalls[0]).toEqual({
            type: 'error',
            keyword: 'kw',
            fromTime: 100,
            toTime: 200,
            page: 1,
            pageSize: 10000,
        })
        expect(audits).toEqual([
            {
                tenantId: 1,
                operatorId: 'u1',
                filter: { type: 'error', keyword: 'kw', fromTime: 100, toTime: 200 },
                rowCount: 1,
            },
        ])
        expect(result.filename).toMatch(/^operation-logs-\d{4}-\d{2}-\d{2}\.csv$/u)
        const [header, line] = result.csv.split('\r\n')
        expect(header).toContain('"createdAt"')
        expect(header).toContain('"apiPath"')
        expect(header).toContain('"userId"')
        expect(line).toContain("'=1+1")
    })
})
