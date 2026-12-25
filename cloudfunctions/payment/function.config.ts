/**
 * 支付体系函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG，不依赖 TCP 连接串。
 * 关键约束：HTTP 网关挂载 /payment，会话鉴权所需 CSRF 密钥必填且缺失时构建期 fail-fast。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'payment',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/payment' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'CSRF_TOKEN_SECRET'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'PAYMENT_ALLOWED_CIDRS'],
    sync: 'optional',
})
