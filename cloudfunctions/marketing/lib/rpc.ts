/**
 * 营销活动 RPC 端口：把活动域的 PG 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与会员/积分同构；
 * 写入错误转 MarketingRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok, data|code, message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { MarketingRequestError } from './response'
import type {
    PromotionCalcInput,
    PromotionCalcResult,
    PromotionListInput,
    PromotionListResult,
    PromotionUpsertInput,
} from '../../../modules/marketing/marketing.contracts'
import type { MarketingFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    SCENE_INVALID: 404,
    QUOTE_NOT_FOUND: 404,
    FORBIDDEN: 403,
    INSUFFICIENT: 422,
    ACTIVITY_NOT_ACTIVE: 409,
    CONFLICT: 409,
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new MarketingRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface MarketingRpc {
    promotionList(tenantId: number, query: PromotionListInput): Promise<PromotionListResult>
    promotionUpsert(tenantId: number, input: PromotionUpsertInput): Promise<{ id: number; name: string; status: number }>
    promotionCalc(tenantId: number, input: PromotionCalcInput): Promise<PromotionCalcResult>
    promotionApply(tenantId: number, input: PromotionCalcInput): Promise<PromotionCalcResult>
    sceneVisitLogAdd(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    customerQuoteGet(tenantId: number, sceneCode: string, customerId: number): Promise<unknown>
    merchantProfileGet(tenantId: number, storeId: number): Promise<unknown>
    sceneDailyStatsList(tenantId: number, limit: number): Promise<unknown>
    miniProgramCodeUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    agentLevelUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    agentUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    agentCommissionApply(tenantId: number, orderId: number): Promise<unknown>
    agentWithdrawAudit(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    collectionActivityUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    collectionParticipantApply(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    customerQuoteUpsert(tenantId: number, input: Record<string, unknown>): Promise<unknown>
    agentLevelList(tenantId: number): Promise<unknown>
    agentList(tenantId: number): Promise<unknown>
    agentWithdrawList(tenantId: number, query: Record<string, unknown>): Promise<unknown>
    collectionActivityList(tenantId: number): Promise<unknown>
    customerCollectionRecords(tenantId: number, customerId: number): Promise<unknown[]>
    customerAgentApply(tenantId: number, openid: string, name: string, phone: string | null): Promise<unknown>
    customerAgentDashboard(tenantId: number, openid: string): Promise<unknown>
    sensitiveCheck(tenantId: number, text: string): Promise<{ level: string }>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: MarketingFunctionConfig): MarketingRpc {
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
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        promotionList: (tenantId, query) =>
            read('promotion_activity_list', { p_tenant_id: tenantId, p_query: query }),
        promotionUpsert: (tenantId, input) =>
            write('promotion_activity_upsert', { p_tenant_id: tenantId, p_payload: input }),
        promotionCalc: (tenantId, input) =>
            write('promotion_calc', { p_tenant_id: tenantId, p_payload: input }),
        promotionApply: (tenantId, input) =>
            write('promotion_apply', { p_tenant_id: tenantId, p_payload: input }),
        sceneVisitLogAdd: (tenantId, input) =>
            write('scene_visit_log_add', { p_tenant_id: tenantId, p_payload: input }),
        customerQuoteGet: (tenantId, sceneCode, customerId) =>
            write('customer_quote_get', { p_tenant_id: tenantId, p_scene_code: sceneCode, p_customer_id: customerId }),
        merchantProfileGet: (tenantId, storeId) =>
            call('merchant_profile_get', { p_tenant_id: tenantId, p_store_id: storeId }),
        sceneDailyStatsList: (tenantId, limit) =>
            read('scene_daily_stats_list', { p_tenant_id: tenantId, p_limit: limit }),
        miniProgramCodeUpsert: (tenantId, input) =>
            write('mini_program_code_upsert', { p_tenant_id: tenantId, p_payload: input }),
        agentLevelUpsert: (tenantId, input) =>
            write('agent_level_upsert', { p_tenant_id: tenantId, p_payload: input }),
        agentUpsert: (tenantId, input) =>
            write('agent_upsert', { p_tenant_id: tenantId, p_payload: input }),
        agentCommissionApply: (tenantId, orderId) =>
            write('agent_commission_apply', { p_tenant_id: tenantId, p_order_id: orderId }),
        agentWithdrawAudit: (tenantId, input) =>
            write('agent_withdraw_audit', { p_tenant_id: tenantId, p_payload: input }),
        collectionActivityUpsert: (tenantId, input) =>
            write('collection_activity_upsert', { p_tenant_id: tenantId, p_payload: input }),
        collectionParticipantApply: (tenantId, input) =>
            write('collection_participant_apply', { p_tenant_id: tenantId, p_payload: input }),
        customerQuoteUpsert: (tenantId, input) =>
            write('customer_quote_upsert', { p_tenant_id: tenantId, p_payload: input }),
        agentLevelList: (tenantId) => read('agent_level_list', { p_tenant_id: tenantId }),
        agentList: (tenantId) => read('agent_list', { p_tenant_id: tenantId }),
        agentWithdrawList: (tenantId, query) =>
            read('agent_withdraw_list', { p_tenant_id: tenantId, p_query: query }),
        collectionActivityList: (tenantId) => read('collection_activity_list', { p_tenant_id: tenantId }),
        customerCollectionRecords: (tenantId, customerId) =>
            read('mall_customer_collection_records', { p_tenant_id: tenantId, p_customer_id: customerId }),
        customerAgentApply: (tenantId, openid, name, phone) =>
            read('mall_customer_agent_apply', {
                p_tenant_id: tenantId, p_openid: openid, p_name: name, p_phone: phone,
            }),
        customerAgentDashboard: (tenantId, openid) =>
            call('mall_customer_agent_dashboard', { p_tenant_id: tenantId, p_openid: openid }),
        sensitiveCheck: async (tenantId, text) => {
            const value = await read<unknown>('sensitive_word_check', { p_tenant_id: tenantId, p_text: text })
            if (!isRecord(value)) throw new Error('内容安全检测返回结构异常')
            return { level: typeof value['level'] === 'string' ? value['level'] : 'PASS' }
        },
    }
}
