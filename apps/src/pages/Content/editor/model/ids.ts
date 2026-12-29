/**
 * 块 id 生成器：为运行时块提供全局唯一标识，供解析、拆分、插入等路径统一取用。
 * 复用约定：优先使用 Web Crypto 的 randomUUID，Node 测试环境同样可用，不引入额外依赖。
 * 关键约束：id 只在编辑器运行时存在，不持久化到 Markdown，页面加载时重新生成。
 */
export const createBlockId = (): string => crypto.randomUUID()
