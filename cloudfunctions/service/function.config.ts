/**
 * 服务函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG，不依赖 TCP 连接串。
 * 关键约束：HTTP 网关挂载 /service，会话身份经 CloudBase Auth Bearer 解析且不注入额外密钥。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'service',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/service' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'WECHAT_MINI_APP_ID', 'WECHAT_MINI_APP_SECRET', 'TERMINAL_SESSION_KEY'],
    optionalEnvKeys: [
        'CLOUDBASE_REGION',
        'SERVICE_ALLOWED_CIDRS',
        'SERVICE_INTERNAL_KEY',
        'VITE_FILE_DOMAIN',
        'GRAY_GATEWAY_HOSTS',
        'GRAY_VERSIONS',
        'OFFLINE_CREDENTIAL_KEY',
        'DISPLAY_WS_HOST',
        'DISPLAY_INTERNAL_KEY',
    ],
    sync: 'optional',
})
