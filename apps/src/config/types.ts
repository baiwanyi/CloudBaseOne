/**
 * 站点配置契约：定义扩展模块启停列表。
 * 复用约定：配置结构由框架统一校验，消费端只填写纯数据。
 * 关键约束：空数组表示加载全部模块，不提供运行时兜底修正。
 */
export interface CloudBaseOneConfig {
    enabledModules: string[]
}
