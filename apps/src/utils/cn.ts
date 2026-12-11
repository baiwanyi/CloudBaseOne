/**
 * Tailwind class 合并工具，直接复用项目已安装的 cn 包。
 * 复用约定：组件统一从 @apps/utils 引入，不在各包内重复实现合并逻辑。
 * 关键约束：保持与 shadcn 组件一致的 class 处理语义。
 */
export { cn } from 'cn'
