/**
 * CloudBase 初始化命令测试：覆盖 env 模板合并、随机密钥生成、缺失校验与 .env.local 组装。
 * 复用约定：只测纯函数，不读写真实 .env 文件。
 * 关键约束：已有非空值不得被覆盖；空随机密钥必须补齐；缺失键须准确返回。
 */
import { describe, expect, it } from 'vitest'
import {
    buildEnvLocalContent,
    buildInitSteps,
    findMissingKeys,
    mergeEnvTemplate,
    parseEnvValues,
    REQUIRED_RUNTIME_KEYS,
} from '../apps/scripts/cloudbase-init'

const TEMPLATE = [
    '# 注释行应被忽略',
    'CLOUDBASE_ENV_ID=',
    'CLOUDBASE_REGION=ap-shanghai',
    'AUTH_SESSION_KEY=',
    'CSRF_TOKEN_SECRET=',
    'VITE_API_BASE=/api',
].join('\n')

describe('parseEnvValues', () => {
    it('解析键值、忽略注释并保留值中的等号', () => {
        const values = parseEnvValues('# 头部注释\nPG_DSN=postgres://user:pass@host/db?sslmode=require\nVITE_API_BASE=/api\n非法行')
        expect(values['PG_DSN']).toBe('postgres://user:pass@host/db?sslmode=require')
        expect(values['VITE_API_BASE']).toBe('/api')
        expect(values['注释行应被忽略']).toBeUndefined()
    })

    it('同名键以后出现为准', () => {
        expect(parseEnvValues('A=1\nA=2')['A']).toBe('2')
    })
})

describe('mergeEnvTemplate', () => {
    it('空配置按模板补齐默认值并生成随机密钥', () => {
        const result = mergeEnvTemplate('', TEMPLATE)
        const values = parseEnvValues(result.content)
        expect(values['CLOUDBASE_ENV_ID']).toBe('')
        expect(values['CLOUDBASE_REGION']).toBe('ap-shanghai')
        expect(values['VITE_API_BASE']).toBe('/api')
        expect(values['AUTH_SESSION_KEY']).toMatch(/^[A-Za-z0-9+/]{43}=$/u)
        expect(values['CSRF_TOKEN_SECRET']).toMatch(/^[0-9a-f]{64}$/u)
        expect(result.addedKeys).toEqual([
            'CLOUDBASE_ENV_ID',
            'CLOUDBASE_REGION',
            'AUTH_SESSION_KEY',
            'CSRF_TOKEN_SECRET',
            'VITE_API_BASE',
        ])
        expect(result.generatedKeys).toEqual(['AUTH_SESSION_KEY', 'CSRF_TOKEN_SECRET'])
    })

    it('保留已有非空值，只补空随机密钥与缺失键', () => {
        const existing = 'CLOUDBASE_REGION=ap-guangzhou\nAUTH_SESSION_KEY=\nCUSTOM_VALUE=keep\n'
        const result = mergeEnvTemplate(existing, TEMPLATE)
        const values = parseEnvValues(result.content)
        expect(values['CLOUDBASE_REGION']).toBe('ap-guangzhou')
        expect(values['CUSTOM_VALUE']).toBe('keep')
        expect(values['AUTH_SESSION_KEY']).not.toBe('')
        expect(values['CLOUDBASE_ENV_ID']).toBe('')
        expect(result.addedKeys).toEqual(['CLOUDBASE_ENV_ID', 'CSRF_TOKEN_SECRET', 'VITE_API_BASE'])
        expect(result.generatedKeys).toEqual(['AUTH_SESSION_KEY', 'CSRF_TOKEN_SECRET'])
    })

    it('不覆盖已有随机密钥', () => {
        const existing = "AUTH_SESSION_KEY=existing-secret\n"
        const result = mergeEnvTemplate(existing, TEMPLATE)
        expect(parseEnvValues(result.content)['AUTH_SESSION_KEY']).toBe('existing-secret')
        expect(result.generatedKeys).toEqual(['CSRF_TOKEN_SECRET'])
    })

    it('publishable key 仅写入 .env.local，不进入 .env 模板合并', () => {
        const result = mergeEnvTemplate('', 'VITE_PUBLISHABLE_KEY=\nVITE_API_BASE=/api\n')
        expect(parseEnvValues(result.content)['VITE_PUBLISHABLE_KEY']).toBeUndefined()
        expect(result.addedKeys).toEqual(['VITE_API_BASE'])
    })
})

describe('buildEnvLocalContent', () => {
    it('文件不存在时创建含占位键的头注释', () => {
        expect(buildEnvLocalContent(null, '')).toBe(
            '# CloudBase Web SDK publishable key（公开凭证，供浏览器端 SDK 初始化）\nVITE_PUBLISHABLE_KEY=\n',
        )
    })

    it('保留已有值与其它行，空占位时回填已知值', () => {
        const content = buildEnvLocalContent('OTHER=1\nVITE_PUBLISHABLE_KEY=\n', 'publishable-key')
        expect(content).toBe('OTHER=1\nVITE_PUBLISHABLE_KEY=publishable-key\n')
        const kept = buildEnvLocalContent('VITE_PUBLISHABLE_KEY=existing\n', 'publishable-key')
        expect(parseEnvValues(kept)['VITE_PUBLISHABLE_KEY']).toBe('existing')
    })
})

describe('findMissingKeys', () => {
    it('识别空值、缺失键并支持进程环境兜底', () => {
        const values = { A: '', B: 'value', C: '   ' }
        const missing = findMissingKeys(values, ['A', 'B', 'C', 'D'], { A: 'from-env' })
        expect(missing).toEqual(['C', 'D'])
    })

    it('必填清单唯一', () => {
        expect(new Set(REQUIRED_RUNTIME_KEYS).size).toBe(REQUIRED_RUNTIME_KEYS.length)
        expect(REQUIRED_RUNTIME_KEYS).toContain('CLOUDBASE_APIKEY')
        expect(REQUIRED_RUNTIME_KEYS).toContain('VITE_PUBLISHABLE_KEY')
    })
})

describe('buildInitSteps', () => {
    it('云函数仅直接引用一次 cbf deploy，不在消费端拼装部署参数', () => {
        expect(buildInitSteps('/cbf/index.mjs', '/scripts/db.ts', false)).toEqual([
            { label: '构建并部署云函数', args: ['/cbf/index.mjs', 'deploy'] },
        ])
    })

    it('配置 PG_DSN 时先建表再调用 cbf deploy', () => {
        expect(buildInitSteps('/cbf/index.mjs', '/scripts/db.ts', true)).toEqual([
            { label: '数据库建表与种子', args: ['/scripts/db.ts', 'create'] },
            { label: '构建并部署云函数', args: ['/cbf/index.mjs', 'deploy'] },
        ])
    })
})
