/**
 * 小程序 CI 构建、预览与上传：packNpmManually 构建 npm 并校验主包/分包/总包体积门禁。
 * 复用约定：使用 miniprogram-ci 稳定版，网关地址由构建期注入 miniprogram/config.js。
 * 关键约束：AppID 与上传私钥仅经环境变量传入，禁止默认回退值；体积超限立即阻断发布。
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import ci from 'miniprogram-ci'

const PROJECT_DIR = resolve(process.cwd(), 'miniprogram')
const MAX_MAIN_BYTES = 2 * 1024 * 1024
const MAX_SUB_BYTES = 2 * 1024 * 1024
const MAX_TOTAL_BYTES = 20 * 1024 * 1024

interface SubPackageInfo {
    readonly name?: string
    readonly size: number
}

function requiredEnv(name: string): string {
    const value = process.env[name]
    if (!value) throw new Error(`缺少环境变量 ${name}`)
    return value
}

function assertSize(subPackageInfo: readonly SubPackageInfo[]): void {
    const packages = (subPackageInfo || []).filter((item) => item.name !== '__FULL__')
    for (const pkg of packages) {
        const limit = pkg.name ? MAX_SUB_BYTES : MAX_MAIN_BYTES
        if (pkg.size > limit) throw new Error(`分包 ${pkg.name || 'main'} 体积 ${pkg.size} 超过上限 ${limit}`)
    }
    const total = packages.reduce((sum, item) => sum + (item.size || 0), 0)
    if (total > MAX_TOTAL_BYTES) throw new Error(`总包体积 ${total} 超过上限 ${MAX_TOTAL_BYTES}`)
}

async function buildNpm(): Promise<void> {
    await ci.packNpmManually({
        packageJsonPath: resolve(PROJECT_DIR, 'package.json'),
        miniprogramNpmDistDir: PROJECT_DIR,
    })
}

const mode = process.argv[2] || 'check'
await buildNpm()
if (mode === 'check') {
    if (!existsSync(resolve(PROJECT_DIR, 'config.js'))) throw new Error('缺少构建期注入的 miniprogram/config.js')
    console.info('小程序 npm 构建完成，构建期配置已就绪')
    process.exit(0)
}

const project = new ci.Project({
    appid: requiredEnv('MP_APPID'),
    type: 'miniProgram',
    projectPath: PROJECT_DIR,
    privateKeyPath: requiredEnv('MP_PRIVATE_KEY_PATH'),
    ignores: ['node_modules/**/*'],
})

if (mode === 'preview' || mode === 'upload') {
    const options = {
        project,
        version: requiredEnv('MP_VERSION'),
        desc: requiredEnv('MP_DESC'),
        robot: Number(requiredEnv('MP_ROBOT')),
        setting: { es6: true, minifyJS: true, minifyWXSS: true },
    }
    const result = mode === 'preview' ? await ci.preview(options) : await ci.upload(options)
    assertSize(result.subPackageInfo || [])
    console.info(`小程序 ${mode} 通过`, result.subPackageInfo)
} else {
    throw new Error(`未知模式 ${mode}`)
}
