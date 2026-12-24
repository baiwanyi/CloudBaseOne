/**
 * 应用通用 Hook 统一出口，聚合跨页面共享的 UI 状态与布局能力。
 * 复用约定：页面专属业务 Hook 位于各自页面目录的 hook/ 下，不从本入口导出。
 * 关键约束：本 barrel 仅聚合通用能力，不绑定单一页面的业务服务或数据契约。
 */
export * from './useCountdown'
export * from './useDebounce'
export * from './useDeleteConfirm'
export * from './useFormDialog'
export * from './useIntersectionObserver'
export * from './useIsMobile'
export * from './usePagination'
export * from './usePublicMenus'
export * from './useSiteMeta'
export * from './useSortSwap'
export * from './useTable'
export * from './useTheme'
export * from './useTranslation'
