/**
 * 系统配置预设：声明所有合法键名、分组、类型、默认值与读取边界。
 * 复用约定：从 webianone-react 的 P0 预设迁移，结构遵循本函数 OptionPreset；服务端据此权威校验。
 * 关键约束：键名全局唯一，encrypt 项标记 secret 并加密存储，公开键受白名单约束。
 */
import type { OptionPreset } from './types'

export const GROUP_LABELS: Readonly<Record<string, string>> = Object.freeze({
    general: '基本设置',
    storage: '存储配置',
    wechat: '微信配置',
    payment: '支付设置',
    notification: '通知设置',
    agent: '代理商设置',
    cloudbase: 'CloudBase 配置',
    cloudrun: 'CloudRun 计费',
    password_policy: '密码策略',
})

export const CONFIG_PRESETS: readonly OptionPreset[] = Object.freeze([
    { key: 'site_name', group: 'general', desc: '站点名称', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_logo', group: 'general', desc: '站点 Logo URL', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_appname', group: 'general', desc: '站点应用名称（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_author', group: 'general', desc: '站点作者（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_email', group: 'general', desc: '联系邮箱（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_description', group: 'general', desc: '站点描述（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'site_keywords', group: 'general', desc: '站点关键词（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'retention_policy', group: 'general', desc: '数据保留策略（公开元信息）', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'page_size', group: 'general', desc: '列表每页显示条数', valueType: 'string', defaultValue: '20', encrypt: false, scope: 'public' },
    { key: 'payment_methods', group: 'payment', desc: '支持的支付方式', valueType: 'select', candidates: ['wechat', 'alipay'], defaultValue: 'wechat', encrypt: false, scope: 'internal', noCache: true },
    { key: 'wxpay_mch_id', group: 'payment', desc: '微信支付商户号', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_api_v3_key', group: 'payment', desc: '微信支付 API v3 密钥', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_cert_p12', group: 'payment', desc: '微信支付 PKCS12 证书内容（base64）', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_cert_pem', group: 'payment', desc: '微信支付 PEM 证书内容', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_cert_key', group: 'payment', desc: '微信支付证书私钥内容', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_private_key', group: 'payment', desc: '微信支付商户 API 私钥（PEM）', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'wxpay_serial_no', group: 'payment', desc: '商户证书序列号', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'wxpay_public_key', group: 'payment', desc: '微信支付公钥（PEM）', valueType: 'text', encrypt: false, scope: 'internal' },
    { key: 'wxpay_notify_url', group: 'payment', desc: '微信支付回调通知 URL', valueType: 'string', defaultValue: 'https://your-domain.com/api/payment/notify', encrypt: false, scope: 'internal' },
    { key: 'alipay_app_id', group: 'payment', desc: '支付宝 AppId', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'wechat_app_id', group: 'wechat', desc: '微信小程序 AppId', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'wechat_app_secret', group: 'wechat', desc: '微信小程序 AppSecret', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'notification_email', group: 'notification', desc: '通知邮箱', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'notification_sms_provider', group: 'notification', desc: '短信服务商', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'agent_rules', group: 'agent', desc: '代理制度说明内容', valueType: 'text', defaultValue: '<h3>代理制度</h3><p>欢迎加入推广体系，请遵守相关规范。</p>', encrypt: false, scope: 'internal' },
    { key: 'agent_commission_desc', group: 'agent', desc: '返佣比例说明', valueType: 'text', defaultValue: '<p>您将按照设置的提成比例获得每笔订单的提成。</p>', encrypt: false, scope: 'internal' },
    { key: 'agent_settle_cycle_desc', group: 'agent', desc: '结算周期说明', valueType: 'text', defaultValue: '<p>提成金额将在结算周期内自动结算到您的账户。</p>', encrypt: false, scope: 'internal' },
    { key: 'agent_withdraw_process', group: 'agent', desc: '提现流程说明', valueType: 'text', defaultValue: '<p>提交提现申请后，管理员将在 3 个工作日内审核处理。</p>', encrypt: false, scope: 'internal' },
    { key: 'notify_template_agent_approve', group: 'agent', desc: '审核通过通知模板 ID（微信订阅消息）', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'notify_template_agent_reject', group: 'agent', desc: '审核驳回通知模板 ID（微信订阅消息）', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'notify_template_settle_done', group: 'agent', desc: '结算完成通知模板 ID（微信订阅消息）', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'notify_template_password_reset', group: 'notification', desc: '密码重置通知模板 ID', valueType: 'string', encrypt: false, scope: 'internal' },
    { key: 'auto_withdraw_threshold', group: 'agent', desc: '自动提现阈值（0=关闭）', valueType: 'string', defaultValue: '0', encrypt: false, scope: 'internal' },
    { key: 'agent_freq_window', group: 'agent', desc: '恶意下单检测时间窗口（分钟），0=关闭', valueType: 'string', defaultValue: '5', encrypt: false, scope: 'internal', cacheTtlMs: 5000 },
    { key: 'agent_freq_limit', group: 'agent', desc: '恶意下单检测窗口内最大次数', valueType: 'string', defaultValue: '5', encrypt: false, scope: 'internal', cacheTtlMs: 5000 },
    { key: 'agent_fraud_min_amount', group: 'agent', desc: '恶意下单检测最低订单金额（元）', valueType: 'string', defaultValue: '1', encrypt: false, scope: 'internal', cacheTtlMs: 5000 },
    { key: 'agent_refund_rate_threshold', group: 'agent', desc: '退款率阈值（百分比），超过后冻结结算', valueType: 'string', defaultValue: '30', encrypt: false, scope: 'internal', cacheTtlMs: 5000 },
    { key: 'cloudbase_env_id', group: 'cloudbase', desc: 'CloudBase 环境 ID', valueType: 'string', encrypt: false, scope: 'public' },
    { key: 'cloudbase_secret_id', group: 'cloudbase', desc: 'CloudBase SecretId', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'cloudbase_secret_key', group: 'cloudbase', desc: 'CloudBase SecretKey', valueType: 'secret', encrypt: true, scope: 'secret' },
    { key: 'cloudbase_region', group: 'cloudbase', desc: 'CloudBase 地域', valueType: 'string', defaultValue: 'ap-guangzhou', encrypt: false, scope: 'internal' },
    { key: 'cloudrun_price_per_hour', group: 'cloudrun', desc: 'CloudRun 每小时单价（元/核时）', valueType: 'string', defaultValue: '0.45', encrypt: false, scope: 'internal' },
    { key: 'traffic_price_per_gb', group: 'cloudrun', desc: '出站流量单价（元/GB）', valueType: 'string', defaultValue: '0.8', encrypt: false, scope: 'internal' },
    { key: 'storage_price_per_gb', group: 'cloudrun', desc: '云存储单价（元/GB/月）', valueType: 'string', defaultValue: '0.004', encrypt: false, scope: 'internal' },
    { key: 'cloudbase_package', group: 'cloudrun', desc: 'CloudBase 套餐', valueType: 'select', candidates: ['basic', 'pro'], defaultValue: 'basic', encrypt: false, scope: 'internal' },
    { key: 'cloudrun_min_instances', group: 'cloudrun', desc: 'CloudRun 最小实例数', valueType: 'string', defaultValue: '1', encrypt: false, scope: 'internal' },
    { key: 'cloudrun_max_instances', group: 'cloudrun', desc: 'CloudRun 最大实例数', valueType: 'string', defaultValue: '10', encrypt: false, scope: 'internal' },
    { key: 'password_min_length', group: 'password_policy', desc: '密码最小长度', valueType: 'select', candidates: ['6', '8', '10', '12', '16'], defaultValue: '8', encrypt: false, scope: 'internal' },
    { key: 'password_require_upper', group: 'password_policy', desc: '需包含大写字母', valueType: 'boolean', candidates: ['true', 'false'], defaultValue: 'true', encrypt: false, scope: 'internal' },
    { key: 'password_require_lower', group: 'password_policy', desc: '需包含小写字母', valueType: 'boolean', candidates: ['true', 'false'], defaultValue: 'true', encrypt: false, scope: 'internal' },
    { key: 'password_require_digit', group: 'password_policy', desc: '需包含数字', valueType: 'boolean', candidates: ['true', 'false'], defaultValue: 'true', encrypt: false, scope: 'internal' },
    { key: 'password_require_special', group: 'password_policy', desc: '需包含特殊字符', valueType: 'boolean', candidates: ['true', 'false'], defaultValue: 'false', encrypt: false, scope: 'internal' },
    { key: 'password_history_count', group: 'password_policy', desc: '历史禁止条数', valueType: 'select', candidates: ['3', '5', '10'], defaultValue: '5', encrypt: false, scope: 'internal' },
    { key: 'password_expire_days', group: 'password_policy', desc: '密码过期天数(0=永不过期)', valueType: 'select', candidates: ['0', '30', '60', '90'], defaultValue: '0', encrypt: false, scope: 'internal' },
])

export const PRESET_BY_KEY: ReadonlyMap<string, OptionPreset> = new Map(
    CONFIG_PRESETS.map((preset) => [preset.key, preset]),
)
