/**
 * 登录方式契约：集中定义可选登录方式标识，供站点配置与登录 Hook 共用。
 * 复用约定：配置层与业务层统一从本模块导入，避免各自定义字面量联合类型。
 * 关键约束：OAuthProvider 为 LoginMethod 剔除邮箱/短信验证码后的子集，与第三方跳转登录能力范围一致。
 */

/** 站点配置可开启的全部登录方式 */
export type LoginMethod = 'email' | 'sms' | 'google' | 'wechat' | 'github'

/** 走第三方跳转的登录方式，不包含邮箱与短信验证码 */
export type OAuthProvider = Exclude<LoginMethod, 'email' | 'sms'>
