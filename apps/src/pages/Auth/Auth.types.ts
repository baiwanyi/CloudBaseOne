/**
 * 认证模块共享业务类型：集中登录与注册的表单模式、输入值与字段错误结构。
 * 复用约定：由认证 Hook 与页面私有 layout/、block/ 子组件共同导入，避免子组件反向依赖入口或重复定义类型。
 * 关键约束：仅声明页面级业务类型，组件 Props 留在各自组件文件内；不引入运行时逻辑。
 */

/** 登录方式 */
export type LoginMode = 'password' | 'email' | 'sms'

/** 登录表单字段错误：按 Input 字段归类，供页面设置 aria-invalid 与错误文案 */
export interface LoginErrors {
    email?: string
    password?: string
    code?: string
    phone?: string
    general?: string
}

/** 登录表单填写值：用于判断当前登录模式的必填项是否已填齐 */
export interface LoginFormValues {
    email: string
    emailCode: string
    password: string
    phone: string
    smsCode: string
}

/** 注册表单字段错误 */
export interface RegisterErrors {
    email?: string
    password?: string
    confirmPassword?: string
    code?: string
    general?: string
}
