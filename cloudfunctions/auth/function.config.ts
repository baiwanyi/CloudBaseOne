/**
 * 认证函数部署配置：唯一来源，构建脚本据此生成 cloudbaserc 并注入环境变量。
 * 复用约定：name 与目录名一致；envKeys 声明必填变量，optionalEnvKeys 为可选调优项。
 * 关键约束：会话密钥、CSRF 密钥与环境 API Key 均为必填，缺失构建期 fail-fast；
 * 数据与身份核验统一走 CloudBase 网关（API Key + 用户 access_token），不依赖 TCP 数据库连接串。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'auth',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/auth' }],
    envKeys: [
        'CLOUDBASE_ENV_ID',
        'CLOUDBASE_APIKEY',
        'AUTH_SESSION_KEY',
        'CSRF_TOKEN_SECRET',
    ],
    optionalEnvKeys: [
        'CLOUDBASE_REGION',
        'SESSION_TTL_SECONDS',
        'RENEW_THRESHOLD_SECONDS',
        'BLOCK_WINDOW_SECONDS',
        'MAX_IP_FAILURES',
        'MAX_USER_FAILURES',
        'BLOCK_DURATION_SECONDS',
    ],
    sync: 'optional',
})
