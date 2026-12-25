/**
 * 日志查询函数部署配置：唯一来源，构建脚本据此生成 cloudbaserc 并注入环境变量。
 * 复用约定：name 与目录名一致；envKeys 声明必填变量，optionalEnvKeys 声明可选调优项。
 * 关键约束：会话与文档库所需变量缺失时构建期 fail-fast；同步策略为 optional。
 */
import { defineFunctionConfig } from 'cloudfunctionone/config'

export default defineFunctionConfig({
    name: 'system',
    timeout: 60,
    memorySize: 1024,
    runtime: 'Nodejs24.11',
    triggers: [{ type: 'http', path: '/system' }],
    envKeys: [
        'CLOUDBASE_ENV_ID',
        'CLOUDBASE_APIKEY',
        'CSRF_TOKEN_SECRET',
    ],
    optionalEnvKeys: [
        'CLOUDBASE_REGION',
        'CLOUDBASE_SECRET_ID',
        'CLOUDBASE_SECRET_KEY',
    ],
    sync: 'optional',
})
