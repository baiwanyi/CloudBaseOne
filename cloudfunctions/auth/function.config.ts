/**
 * 认证函数部署配置：唯一来源，构建脚本据此生成 cloudbaserc 并注入环境变量。
 * 复用约定：name 与目录名一致；envKeys 声明必填变量，optionalEnvKeys 为可选注入项。
 * 关键约束：环境 ID 与服务端 API Key 必填，缺失构建期 fail-fast；区域为可选项。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'auth',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/auth' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'WECHAT_MINI_APP_ID', 'WECHAT_MINI_APP_SECRET', 'TERMINAL_SESSION_KEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION'],
    sync: 'optional',
})
