/**
 * 静态站点生成上限：按 60s 云函数超时逐页上传保守取值，实测后调整。
 * 复用约定：运行配置与密钥统一由 content/lib/config.ts 提供，本文件只声明容量约束。
 * 关键约束：页面数、输出总量与包体超限均返回 SITE_BUILD_LIMIT_EXCEEDED，不静默截断。
 */
export const SITE_LIMITS = {
    templateMaxBytes: 2097152,
    templateMaxFiles: 50,
    pagePackageMaxBytes: 5242880,
    maxBuildPages: 50,
    maxBuildBytes: 10485760,
    indexPostLimit: 20,
    archivePostLimit: 100,
    previewExpiresSeconds: 900,
} as const
