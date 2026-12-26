/**
 * CloudBase 初始化命令测试：覆盖 env 模板合并、随机密钥生成、缺失校验与 .env.local 组装。
 * 复用约定：只测纯函数，不读写真实 .env 文件。
 * 关键约束：已有非空值不得被覆盖；空随机密钥必须补齐；缺失键须准确返回。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    buildEnvLocalContent,
    buildInitSteps,
    buildSeedUrl,
    findMissingKeys,
    mergeEnvTemplate,
    parseEnvValues,
    REQUIRED_RUNTIME_KEYS,
    seedDefaultOptions,
} from '../apps/scripts/cloudbase-init'

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

const TEMPLATE = [
    '# 注释行应被忽略',
    'CLOUDBASE_ENV_ID=',
    'CLOUDBASE_REGION=ap-shanghai',
    'OPTIONS_ENCRYPTION_KEY=',
    'OPTIONS_ADMIN_KEY=',
    'MEMBER_ADMIN_KEY=',
    'VITE_API_BASE=/api',
].join('\n')

describe('parseEnvValues', () => {
    it('解析键值、忽略注释并保留值中的等号', () => {
        const values = parseEnvValues(
            '# 头部注释\nPG_DSN=postgres://user:pass@host/db?sslmode=require\nVITE_API_BASE=/api\n非法行',
        )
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
        expect(values['OPTIONS_ENCRYPTION_KEY']).toMatch(/^[A-Za-z0-9+/]{43}=$/u)
        expect(values['OPTIONS_ADMIN_KEY']).toMatch(/^[0-9a-f]{64}$/u)
        expect(values['MEMBER_ADMIN_KEY']).toMatch(/^[0-9a-f]{64}$/u)
        expect(result.addedKeys).toEqual([
            'CLOUDBASE_ENV_ID',
            'CLOUDBASE_REGION',
            'OPTIONS_ENCRYPTION_KEY',
            'OPTIONS_ADMIN_KEY',
            'MEMBER_ADMIN_KEY',
            'VITE_API_BASE',
        ])
        expect(result.generatedKeys).toEqual(['OPTIONS_ENCRYPTION_KEY', 'OPTIONS_ADMIN_KEY', 'MEMBER_ADMIN_KEY'])
    })

    it('保留已有非空值，只补空随机密钥与缺失键', () => {
        const existing = 'CLOUDBASE_REGION=ap-guangzhou\nOPTIONS_ENCRYPTION_KEY=\nCUSTOM_VALUE=keep\n'
        const result = mergeEnvTemplate(existing, TEMPLATE)
        const values = parseEnvValues(result.content)
        expect(values['CLOUDBASE_REGION']).toBe('ap-guangzhou')
        expect(values['CUSTOM_VALUE']).toBe('keep')
        expect(values['OPTIONS_ENCRYPTION_KEY']).not.toBe('')
        expect(values['CLOUDBASE_ENV_ID']).toBe('')
        expect(result.addedKeys).toEqual(['CLOUDBASE_ENV_ID', 'OPTIONS_ADMIN_KEY', 'MEMBER_ADMIN_KEY', 'VITE_API_BASE'])
        expect(result.generatedKeys).toEqual(['OPTIONS_ENCRYPTION_KEY', 'OPTIONS_ADMIN_KEY', 'MEMBER_ADMIN_KEY'])
    })

    it('不覆盖已有随机密钥', () => {
        const existing = 'OPTIONS_ADMIN_KEY=existing-secret\n'
        const result = mergeEnvTemplate(existing, TEMPLATE)
        expect(parseEnvValues(result.content)['OPTIONS_ADMIN_KEY']).toBe('existing-secret')
        expect(result.generatedKeys).toEqual(['OPTIONS_ENCRYPTION_KEY', 'MEMBER_ADMIN_KEY'])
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
        expect(REQUIRED_RUNTIME_KEYS).toContain('MEMBER_ADMIN_KEY')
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

describe('buildSeedUrl', () => {
    it('默认按环境 ID 拼接服务域名且不附加 /api 前缀', () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', '')
        vi.stubEnv('VITE_API_URL', '')
        expect(buildSeedUrl({ CLOUDBASE_ENV_ID: 'test-env' })).toBe(
            'https://test-env.service.tcloudbase.com/options/internal/seed',
        )
    })

    it('优先使用完整网关域名的 origin', () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', '')
        vi.stubEnv('VITE_API_URL', '')
        expect(
            buildSeedUrl({
                CLOUDBASE_ENV_ID: 'test-env',
                VITE_API_URL: 'https://gateway.example.com:8443/path',
                VITE_API_BASE: '/custom-api/',
            }),
        ).toBe('https://gateway.example.com:8443/options/internal/seed')
    })

    it('非法网关地址抛出中文错误', () => {
        vi.stubEnv('VITE_API_URL', '')
        expect(() => buildSeedUrl({ CLOUDBASE_ENV_ID: 'test-env', VITE_API_URL: 'not-a-url' })).toThrow(
            'VITE_API_URL 不是合法的网关地址',
        )
    })
})

describe('seedDefaultOptions', () => {
    it('携带管理 Bearer 调用内部端点并返回新建与跳过统计', async () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', '')
        vi.stubEnv('OPTIONS_ADMIN_KEY', '')
        vi.stubEnv('VITE_API_URL', '')
        const fetchMock = vi.fn().mockResolvedValue({
            ok: true,
            json: async () => ({ requestId: 'r1', result: { created: 12, skipped: 3 } }),
        })
        vi.stubGlobal('fetch', fetchMock)
        const result = await seedDefaultOptions({ CLOUDBASE_ENV_ID: 'test-env', OPTIONS_ADMIN_KEY: 'admin-key' })
        expect(result).toEqual({ created: 12, skipped: 3 })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(url).toBe('https://test-env.service.tcloudbase.com/options/internal/seed')
        expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer admin-key')
        expect(init.body).toBe('{}')
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('业务失败返回中文错误且不回显密钥', async () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', '')
        vi.stubEnv('OPTIONS_ADMIN_KEY', '')
        vi.stubGlobal(
            'fetch',
            vi.fn().mockResolvedValue({
                ok: false,
                status: 401,
                json: async () => ({ requestId: 'r2', code: 'AUTH_INVALID', message: '鉴权无效' }),
            }),
        )
        await expect(
            seedDefaultOptions({ CLOUDBASE_ENV_ID: 'test-env', OPTIONS_ADMIN_KEY: 'secret-key' }),
        ).rejects.toThrow('默认配置播种失败：鉴权无效')
    })

    it('缺少管理密钥时拒绝发起请求', async () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', '')
        vi.stubEnv('OPTIONS_ADMIN_KEY', '')
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        await expect(seedDefaultOptions({ CLOUDBASE_ENV_ID: 'test-env' })).rejects.toThrow(
            '缺少 CLOUDBASE_ENV_ID 或 OPTIONS_ADMIN_KEY',
        )
        expect(fetchMock).not.toHaveBeenCalled()
    })
})
