/**
 * 官网默认展示数据：构建期预渲染与客户端接管共用，可由构建期拉取的公开内容覆盖。
 * 复用约定：价格单位整数分，套餐档位与广告档位字典与数据库一致。
 * 关键约束：静态基线不含密钥或用户信息；动态内容仅经内容云函数公开端点读取。
 */

export interface SiteSection {
    sectionKey: string
    title: string
    body: string
}

export interface PricingPlan {
    code: string
    name: string
    priceCentsMonthly: number
    mallSkuLimit: number
    mallOrderLimit: number
    features: string[]
}

export interface HelpArticle {
    slug: string
    title: string
    content: string
    category: string
}

export const SITE_CONTENT: Record<string, SiteSection[]> = {
    HOME: [
        { sectionKey: 'hero', title: '微边商户运营平台', body: '以 CloudBase 为底座，覆盖商品、订单、支付、库存、商城与经营分析的一体化商户平台。' },
        { sectionKey: 'value', title: '一套数据，多端经营', body: '门店收银、小程序商城与 Web 后台共用主数据与七态订单状态机，租户隔离与幂等写入贯穿全链路。' },
    ],
    PRODUCT: [
        { sectionKey: 'overview', title: '核心能力', body: '商品与 SKU、库存 CAS、订单履约、支付对账、物流回调、优惠券与积分计费、售后与经营预估。' },
    ],
    PRICING: [
        { sectionKey: 'intro', title: '按档位选择', body: '所有档位均包含基础经营能力，商城权益与配额按档位递增，交易资金直达商户账户。' },
    ],
    HELP: [
        { sectionKey: 'intro', title: '帮助中心', body: '快速上手、支付接入、商城配置与运维常见问题。' },
    ],
    CONTACT: [
        { sectionKey: 'intro', title: '联系我们', body: '提交咨询后由商务团队跟进，手机号仅保存尾号脱敏摘要。' },
    ],
    TENANT: [
        { sectionKey: 'intro', title: '商户展示页', body: '由场景短码解析租户，展示商户档案与上架商品。' },
    ],
}

export const PRICING_PLANS: PricingPlan[] = [
    { code: 'FREE', name: '免费版', priceCentsMonthly: 0, mallSkuLimit: 0, mallOrderLimit: 0, features: ['商品与订单管理', '门店收银'] },
    { code: 'PERSONAL', name: '个人版', priceCentsMonthly: 9900, mallSkuLimit: 100, mallOrderLimit: 500, features: ['轻量商城', '优惠券', '物流回调'] },
    { code: 'STANDARD', name: '标准版', priceCentsMonthly: 29900, mallSkuLimit: 500, mallOrderLimit: 3000, features: ['经营分析', '库存预警', '积分计费'] },
    { code: 'PRO', name: '专业版', priceCentsMonthly: 59900, mallSkuLimit: 2000, mallOrderLimit: 20000, features: ['代理商与接龙', '预估与告警', '售后审核'] },
    { code: 'ENTERPRISE', name: '企业版', priceCentsMonthly: 199900, mallSkuLimit: 100000, mallOrderLimit: 1000000, features: ['独立部署', '全链路审计', '专属支持'] },
]

export const HELP_ARTICLES: HelpArticle[] = [
    {
        slug: 'getting-started',
        title: '快速上手：从创建商品到首笔订单',
        category: 'GUIDE',
        content: '依次完成门店与分类配置、商品与 SKU 上架、库存入库、支付通道绑定，即可在 Web 后台或小程序发起首笔订单。',
    },
    {
        slug: 'mall-setup',
        title: '轻量商城配置与运费模板',
        category: 'MALL',
        content: '在商品编辑页开启商城可见并指定频道，配置默认运费模板与顾客收货地址，商城短码解析租户与门店后即可浏览下单。',
    },
]

export const AD_SLOTS: Array<{ code: string; tier: string; title: string }> = [
    { code: 'HOME_TOP', tier: 'ALL', title: 'CloudBase 一体化商户底座' },
    { code: 'HOME_PRO', tier: 'PRO', title: '经营预估与代理商增长能力' },
]

export interface SiteDynamicContent {
    siteContent?: Record<string, SiteSection[]>
    pricingPlans?: PricingPlan[]
    helpArticles?: HelpArticle[]
}

/** 读取构建期注入的公开内容，客户端接管时恒为 null 并回落静态基线 */
export function getSiteDynamicContent(): SiteDynamicContent | null {
    const injected = (globalThis as { __WEBIAN_SITE_CONTENT__?: SiteDynamicContent }).__WEBIAN_SITE_CONTENT__
    return injected ?? null
}

export const GATEWAY_BASE = (globalThis as { __WEBIAN_GATEWAY__?: string }).__WEBIAN_GATEWAY__ ?? ''
