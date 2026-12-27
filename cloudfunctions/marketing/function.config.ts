/**
 * 营销活动函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 RDB RPC 访问 PG，不依赖 TCP 连接串。
 * 关键约束：HTTP 网关挂载 /marketing，内部端点经 MARKETING_INTERNAL_KEY 鉴权，会话身份经 CloudBase Auth Bearer 解析。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'marketing',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/marketing' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY', 'WECHAT_MINI_APP_ID', 'WECHAT_MINI_APP_SECRET'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'MARKETING_ALLOWED_CIDRS', 'MARKETING_INTERNAL_KEY'],
    sync: 'optional',
})
