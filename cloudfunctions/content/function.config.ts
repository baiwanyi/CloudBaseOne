/**
 * 内容函数部署配置：name 与目录名一致，envKeys 声明必填变量，构建脚本据此生成网关路由。
 * 复用约定：CloudBase 环境 ID 与服务 API Key 必填，经 app.rdb() RPC 访问 PG，不依赖 TCP 连接串；
 * assets 声明内置模板目录随产物部署，运行时 fs 直读 templates/{name}/。
 * 关键约束：HTTP 网关挂载 /content，会话身份经 CloudBase Auth Bearer 解析且不注入额外密钥。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'content',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/content' }],
    envKeys: ['CLOUDBASE_ENV_ID', 'CLOUDBASE_APIKEY'],
    optionalEnvKeys: ['CLOUDBASE_REGION', 'CONTENT_ALLOWED_CIDRS', 'SITE_INTERNAL_TOKEN', 'MEDIA_STORAGE_BUCKET'],
    assets: ['public/templates'],
    sync: 'optional',
})
