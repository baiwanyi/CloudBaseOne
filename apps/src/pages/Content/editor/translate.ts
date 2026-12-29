/**
 * 编辑器翻译函数类型：与 useTranslation 返回的 t 保持同一签名。
 * 复用约定：页面只取一次 t 并向下传递，子组件不重复订阅语言状态。
 * 关键约束：仅描述调用契约，不包含任何实现或默认文案。
 */
export type EditorTranslate = (key: string, params?: Record<string, string | number>) => string
