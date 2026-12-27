/**
 * 小程序构建期网关配置模板：由 CI 按环境生成 miniprogram/config.js，不入库。
 * 复用约定：默认网关与 Web 侧 VITE_API_URL 及云函数 envKeys 同源；灰度路由仅接受白名单域名。
 * 关键约束：禁止写入任何 API Key / Secret / 数据库凭证；禁止保留默认回退域名。
 */

export const GATEWAY_BASE = '<GATEWAY_BASE>'
export const ALLOWED_GATEWAY_HOSTS = ['<GATEWAY_HOST>']
export const ENVIRONMENT = '<ENVIRONMENT>'
