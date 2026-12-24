/**
 * 应用公共工具统一出口，聚合请求、查询串、缓存与设备指纹能力。
 * 复用约定：页面、hooks 与服务层统一从 @apps/utils 导入，避免直接引用具体工具文件。
 * 关键约束：本 barrel 仅聚合导出，不持有认证状态或环境密钥；Token 读写限定于 sessionStorage。
 */
export { APP_INFO, OPTIONS_TENANT_ID, ROUTES } from './constants'
export { buildMenuSections, type MenuEntry, type MenuSection } from './menu-sections'
export { buildQuery, type QueryEntry } from './query'
export { queryClient } from './query-client'
export { generateDeviceFingerprint } from './device-fingerprint'
export {
    createApiClient,
    csrfHeaders,
    registerUnauthorizedRecovery,
    request,
    requestBlob,
    requestWithTenant,
    type ServiceRequestOptions,
} from './request'
export { clearCsrfToken, getCsrfToken, setCsrfToken } from './token-store'
export { applyImageProcess, buildImageProcessParams, type ImageProcessOptionValues } from './image-process'
export { getMediaUrl } from './media-url'
export { md5Hex } from './md5'
