/**
 * 积分计费 RPC 端口：把 credit_* 的 PG 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB（GATEWAY）调用 public 下 SECURITY DEFINER 函数，结果按 DTO 白名单归一。
 * 关键约束：写函数 {ok,data|code,message} 统一解包为 CreditRequestError；不拼接 SQL；异常以 info 摘要记录。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { CreditRequestError } from './response'
import type {
    CreditBalanceDto,
    CreditCommitResult,
    CreditConsumeIdentifyInput,
    CreditGrantInput,
    CreditGrantResult,
    CreditPackApplyInput,
    CreditPackItem,
    CreditPackListResult,
    CreditPolicyDto,
    CreditPolicyUpsertInput,
    CreditPriceCatalogItem,
    CreditReconcileIssue,
    CreditReconcileResult,
    CreditPriceCatalogListResult,
    CreditReserveInput,
    CreditReserveResult,
    CreditReserveStatus,
    CreditRollbackResult,
    CreditShortfallStrategy,
    CreditSource,
} from '../../../modules/credit/credit.contracts'
import type { CreditFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    INVALID_STATUS: 409,
    INSUFFICIENT_CREDIT: 422,
    PRICE_NOT_CONFIGURED: 422,
    PACK_NOT_FOUND: 404,
    CAMPAIGN_NOT_ACTIVE: 409,
    LIMIT_EXCEEDED: 409,
    VALIDATION: 400,
}

export interface CreditRpc {
    grant(tenantId: number, input: CreditGrantInput): Promise<CreditGrantResult>
    reserve(tenantId: number, input: CreditReserveInput): Promise<CreditReserveResult>
    commit(tenantId: number, input: CreditConsumeIdentifyInput): Promise<CreditCommitResult>
    release(tenantId: number, input: CreditConsumeIdentifyInput): Promise<CreditRollbackResult>
    balanceGet(tenantId: number): Promise<CreditBalanceDto>
    policyGet(tenantId: number): Promise<CreditPolicyDto>
    policyUpsert(tenantId: number, input: CreditPolicyUpsertInput): Promise<CreditPolicyDto>
    priceCatalogList(): Promise<CreditPriceCatalogListResult>
    packList(): Promise<CreditPackListResult>
    packApply(tenantId: number, input: CreditPackApplyInput): Promise<CreditGrantResult>
    reconcile(tenantId: number): Promise<CreditReconcileResult>
    campaignList(tenantId: number): Promise<unknown>
    campaignClaim(tenantId: number, campaignCode: string, customerId: number): Promise<unknown>
    ledgerList(tenantId: number, query: Record<string, unknown>): Promise<unknown>
    trend(tenantId: number, days: number): Promise<unknown>
    exportLedger(tenantId: number, limit: number): Promise<unknown>
    ledgerPlatform(tenantId: number): Promise<unknown>
}

function readNumber(raw: Record<string, unknown>, key: string, fallback: number): number {
    const value = raw[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.length > 0) {
        const parsed = Number(value)
        return Number.isFinite(parsed) ? parsed : fallback
    }
    return fallback
}

function readString(raw: Record<string, unknown>, key: string, fallback: string): string {
    const value = raw[key]
    return typeof value === 'string' ? value : fallback
}

function readOptionalString(raw: Record<string, unknown>, key: string): string | null {
    const value = raw[key]
    return typeof value === 'string' && value.length > 0 ? value : null
}

function isCreditSource(value: unknown): value is CreditSource {
    return (
        value === 'SUBSCRIPTION'
        || value === 'CAMPAIGN'
        || value === 'PACK'
        || value === 'COMPENSATION'
        || value === 'MIGRATION'
    )
}

function readStrategy(raw: unknown): CreditShortfallStrategy {
    return raw === 'DEGRADED' || raw === 'GRACE' ? raw : 'STRICT'
}

function isReserveStatus(value: unknown): value is CreditReserveStatus {
    return value === 'AUTH' || value === 'COMMIT' || value === 'ROLLBACK' || value === 'SKIPPED'
}

function expectWriteData(value: unknown, fallbackMessage: string): Record<string, unknown> {
    if (!isRecord(value) || typeof value['ok'] !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value['ok']) {
        const code = typeof value['code'] === 'string' && value['code'].length > 0 ? value['code'] : 'VALIDATION'
        const message =
            typeof value['message'] === 'string' && value['message'].length > 0 ? value['message'] : fallbackMessage
        throw new CreditRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    const data = value['data']
    if (!isRecord(data)) throw new Error('RPC 写入返回数据缺失')
    return data
}

function toGrantResult(data: Record<string, unknown>): CreditGrantResult {
    const source = data['source']
    return {
        grantId: readNumber(data, 'grantId', 0),
        source: isCreditSource(source) ? source : 'PACK',
        amount: readNumber(data, 'amount', 0),
        remaining: readNumber(data, 'remaining', 0),
        expiresAt: readOptionalString(data, 'expiresAt'),
        ...(data['available'] === undefined ? {} : { available: readNumber(data, 'available', 0) }),
        isIdempotent: data['isIdempotent'] === true,
    }
}

function toReserveResult(data: Record<string, unknown>, fallbackEvent: string): CreditReserveResult {
    const rawId = data['consumptionId']
    const status = data['status']
    return {
        consumptionId: typeof rawId === 'number' ? rawId : null,
        status: isReserveStatus(status) ? status : 'AUTH',
        eventType: readString(data, 'eventType', fallbackEvent),
        units: readNumber(data, 'units', 0),
        unitPrice: readNumber(data, 'unitPrice', 0),
        amount: readNumber(data, 'amount', 0),
        ...(data['available'] === undefined ? {} : { available: readNumber(data, 'available', 0) }),
        ...(data['frozen'] === undefined ? {} : { frozen: readNumber(data, 'frozen', 0) }),
        isIdempotent: data['isIdempotent'] === true,
    }
}

function toCommitResult(data: Record<string, unknown>): CreditCommitResult {
    return {
        consumptionId: readNumber(data, 'consumptionId', 0),
        status: 'COMMIT',
        amount: readNumber(data, 'amount', 0),
        ...(data['charged'] === undefined ? {} : { charged: readNumber(data, 'charged', 0) }),
        ...(data['shortfall'] === undefined ? {} : { shortfall: readNumber(data, 'shortfall', 0) }),
        ...(data['available'] === undefined ? {} : { available: readNumber(data, 'available', 0) }),
        ...(data['frozen'] === undefined ? {} : { frozen: readNumber(data, 'frozen', 0) }),
        isIdempotent: data['isIdempotent'] === true,
    }
}

function toReleaseResult(data: Record<string, unknown>): CreditRollbackResult {
    return {
        consumptionId: readNumber(data, 'consumptionId', 0),
        status: 'ROLLBACK',
        amount: readNumber(data, 'amount', 0),
        ...(data['available'] === undefined ? {} : { available: readNumber(data, 'available', 0) }),
        ...(data['frozen'] === undefined ? {} : { frozen: readNumber(data, 'frozen', 0) }),
        isIdempotent: data['isIdempotent'] === true,
    }
}

function toPolicy(raw: unknown): CreditPolicyDto {
    if (!isRecord(raw)) throw new Error('RPC 策略结果结构异常')
    const thresholdsRaw = raw['alertThresholds']
    const multipliersRaw = raw['priceMultipliers']
    const alertThresholds = Array.isArray(thresholdsRaw)
        ? thresholdsRaw.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
        : []
    const priceMultipliers: Record<string, number> = {}
    if (isRecord(multipliersRaw)) {
        for (const [key, value] of Object.entries(multipliersRaw)) {
            if (typeof value === 'number' && Number.isFinite(value)) priceMultipliers[key] = value
            else if (typeof value === 'string' && Number.isFinite(Number(value))) priceMultipliers[key] = Number(value)
        }
    }
    return {
        enabled: raw['enabled'] !== false,
        shortfallStrategy: readStrategy(raw['shortfallStrategy']),
        overdraftLimit: readNumber(raw, 'overdraftLimit', 0),
        alertThresholds,
        priceMultipliers,
        updatedAt: readOptionalString(raw, 'updatedAt'),
    }
}

function toBalance(raw: unknown): CreditBalanceDto {
    if (!isRecord(raw)) throw new Error('RPC 余额结果结构异常')
    return {
        available: readNumber(raw, 'available', 0),
        frozen: readNumber(raw, 'frozen', 0),
        consumedThisMonth: readNumber(raw, 'consumedThisMonth', 0),
        updatedAt: readOptionalString(raw, 'updatedAt'),
    }
}

function toPriceCatalog(raw: unknown): CreditPriceCatalogListResult {
    const itemsRaw = isRecord(raw) && Array.isArray(raw['items']) ? raw['items'] : []
    const items: CreditPriceCatalogItem[] = itemsRaw.filter(isRecord).map((item) => ({
        eventType: readString(item, 'eventType', ''),
        baseCredits: readNumber(item, 'baseCredits', 0),
        complexityFactorMilli: readNumber(item, 'complexityFactorMilli', 1000),
        status: readNumber(item, 'status', 0),
        updatedAt: readString(item, 'updatedAt', ''),
    }))
    return { items }
}

function toReconcile(raw: unknown): CreditReconcileResult {
    const data = expectWriteData(raw, '积分对账失败')
    const accountRaw = data['account']
    const issuesRaw = data['issues']
    const issues: CreditReconcileIssue[] = (Array.isArray(issuesRaw) ? issuesRaw : []).filter(isRecord).map((item) => ({
        code: readString(item, 'code', 'UNKNOWN'),
        message: readString(item, 'message', ''),
        expected: readNumber(item, 'expected', 0),
        actual: readNumber(item, 'actual', 0),
    }))
    return {
        tenantId: readNumber(data, 'tenantId', 0),
        checkedAt: readString(data, 'checkedAt', ''),
        consistent: data['consistent'] === true,
        account: {
            available: isRecord(accountRaw) ? readNumber(accountRaw, 'available', 0) : 0,
            frozen: isRecord(accountRaw) ? readNumber(accountRaw, 'frozen', 0) : 0,
        },
        ledgerDeltaSum: readNumber(data, 'ledgerDeltaSum', 0),
        pendingReserveAmount: readNumber(data, 'pendingReserveAmount', 0),
        issues,
    }
}

function toPacks(raw: unknown): CreditPackListResult {
    const itemsRaw = isRecord(raw) && Array.isArray(raw['items']) ? raw['items'] : []
    const items: CreditPackItem[] = itemsRaw.filter(isRecord).map((item) => ({
        code: readString(item, 'code', ''),
        name: readString(item, 'name', ''),
        amount: readNumber(item, 'amount', 0),
        priceCents: readNumber(item, 'priceCents', 0),
        validityDays: readNumber(item, 'validityDays', 30),
        minTier: readString(item, 'minTier', ''),
        status: readNumber(item, 'status', 0),
    }))
    return { items }
}

export function createCloudBaseRpc(config: CreditFunctionConfig): CreditRpc {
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
        let response: { data?: unknown; error?: { message?: string; code?: string } | null } | null | undefined
        try {
            response = await getRdb().rpc<unknown>(fn, args)
        } catch (error) {
            console.info(
                JSON.stringify({
                    '[credit][RPC异常]': fn,
                    message: error instanceof Error ? error.message.slice(0, 300) : '未知异常',
                }),
            )
            throw error
        }
        const failure = response?.error ?? null
        if (failure !== null) {
            const message =
                typeof failure.message === 'string' && failure.message.length > 0 ? failure.message : `RPC ${fn} 调用失败`
            console.info(
                JSON.stringify({
                    '[credit][RPC失败]': fn,
                    code: failure.code ?? 'UNKNOWN',
                    message: message.slice(0, 300),
                }),
            )
            throw new Error(message)
        }
        return response?.data ?? null
    }
    return {
        grant: async (tenantId, input) =>
            toGrantResult(expectWriteData(await call('credit_grant', { p_tenant_id: tenantId, p_payload: input }), '积分发放失败')),
        reserve: async (tenantId, input) =>
            toReserveResult(
                expectWriteData(
                    await call('credit_consume_reserve', { p_tenant_id: tenantId, p_payload: input }),
                    '积分预留失败',
                ),
                input.eventType,
            ),
        commit: async (tenantId, input) =>
            toCommitResult(
                expectWriteData(
                    await call('credit_consume_commit', { p_tenant_id: tenantId, p_payload: input }),
                    '积分提交失败',
                ),
            ),
        release: async (tenantId, input) =>
            toReleaseResult(
                expectWriteData(
                    await call('credit_consume_release', { p_tenant_id: tenantId, p_payload: input }),
                    '积分回滚失败',
                ),
            ),
        balanceGet: async (tenantId) => toBalance(await call('credit_balance_get', { p_tenant_id: tenantId })),
        policyGet: async (tenantId) => toPolicy(await call('credit_policy_get', { p_tenant_id: tenantId })),
        policyUpsert: async (tenantId, input) =>
            toPolicy(
                expectWriteData(
                    await call('credit_policy_upsert', { p_tenant_id: tenantId, p_payload: input }),
                    '积分策略保存失败',
                ),
            ),
        priceCatalogList: async () => toPriceCatalog(await call('credit_price_catalog_list', {})),
        packList: async () => toPacks(await call('credit_pack_list', {})),
        packApply: async (tenantId, input) =>
            toGrantResult(
                expectWriteData(
                    await call('credit_pack_apply', { p_tenant_id: tenantId, p_payload: input }),
                    '加量包发放失败',
                ),
            ),
        reconcile: async (tenantId) => toReconcile(await call('credit_reconcile', { p_tenant_id: tenantId })),
        campaignList: async (tenantId) => call('credit_campaign_list', { p_tenant_id: tenantId }),
        campaignClaim: async (tenantId, campaignCode, customerId) =>
            expectWriteData(
                await call('credit_campaign_claim', {
                    p_tenant_id: tenantId,
                    p_payload: { campaignCode, customerId },
                }),
                '积分活动领取失败',
            ),
        ledgerList: async (tenantId, query) => call('credit_ledger_list', { p_tenant_id: tenantId, p_query: query }),
        trend: async (tenantId, days) => call('credit_trend', { p_tenant_id: tenantId, p_days: days }),
        exportLedger: async (tenantId, limit) => call('credit_export', { p_tenant_id: tenantId, p_limit: limit }),
        ledgerPlatform: async (tenantId) => call('credit_ledger_platform', { p_tenant_id: tenantId }),
    }
}
