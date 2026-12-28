/**
 * 仓库级全局类型声明，由应用与根配置共同引入。
 * 复用约定：集中声明静态资源模块与 Vite 环境变量，避免各包重复定义。
 * 关键约束：ImportMetaEnv 索引签名兼容 Vite 内置布尔变量，业务配置一律按字符串读取后收窄。
 */
declare module '*.css' {
    const content: never
    export default content
}

declare module '*.svg' {
    const content: string
    export default content
}

declare module '*.png' {
    const content: string
    export default content
}

declare module '*.jpg' {
    const content: string
    export default content
}

declare module '*.jpeg' {
    const content: string
    export default content
}

declare module '*.webp' {
    const content: string
    export default content
}

/** 站点配置虚拟模块：由 Vite/Vitest 别名指向项目根 cloudbaseone.config.ts */
declare module '@project-config' {
    export const cloudbaseOneConfig: import('./cloudbaseone-config').CloudbaseOneConfig
}

interface ImportMetaEnv {
    /** 兼容 Vite 内置 DEV/PROD 布尔值与自定义字符串配置 */
    readonly [key: string]: string | boolean | undefined
    readonly DEV?: boolean
    readonly PROD?: boolean
    readonly MODE?: string
    readonly CLOUDBASE_ENV_ID?: string
    readonly VITE_PUBLISHABLE_KEY?: string
    readonly VITE_API_BASE?: string
    readonly VITE_API_URL?: string
    readonly VITE_FILE_DOMAIN?: string
    readonly MEDIA_STORAGE_BUCKET?: string
}

interface ImportMeta {
    readonly env: ImportMetaEnv
    readonly glob: {
        <T = unknown>(
            pattern: string | string[],
            options: { eager: true; import: 'default' },
        ): Record<string, T>
        <T = unknown>(
            pattern: string | string[],
            options: { eager: true },
        ): Record<string, { default: T }>
        <T = unknown>(pattern: string | string[]): Record<string, () => Promise<T>>
    }
}
