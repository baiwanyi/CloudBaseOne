/**
 * 场景码字典：声明 6 位全局短码长度与场景码业务类型编码。
 * 复用约定：scene.resolve、scene 主表 code_type 与小程序/官网入口共用同一组类型编码，
 * 前后端统一从 @packages/shared-types/scene 引用，禁止在业务代码内联类型字符串。
 * 关键约束：短码为全局唯一 6 位字符串且不编码租户身份；类型编码固定五类，
 * 与场景码解析和归因链路一致，编码一经落库不得改名。
 */

/** 场景短码长度：全局唯一 6 位 */
export const SCENE_CODE_LENGTH = 6

/** 场景码业务类型集合：商户主页、客户专属报价、代理商、收款接龙与小程序商城 */
export const SCENE_CODE_TYPES = [
    'MERCHANT_HOME',
    'CUSTOMER_QUOTE',
    'AGENT_SCENE',
    'COLLECTION',
    'MALL',
] as const

/** 场景码业务类型联合类型 */
export type SceneCodeType = (typeof SCENE_CODE_TYPES)[number]

/** 判断任意值是否为合法场景码业务类型 */
export function isSceneCodeType(value: unknown): value is SceneCodeType {
    return typeof value === 'string' && SCENE_CODE_TYPES.some((type) => type === value)
}
