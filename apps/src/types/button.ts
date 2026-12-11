/**
 * 按钮视觉契约：变体与尺寸类型。
 * 复用约定：UI 组件与业务页面共享同一组枚举，避免各自定义字符串联合。
 * 关键约束：新增取值必须同步更新组件实现与使用方。
 */
export type ButtonVariant =
    | 'default'
    | 'outline'
    | 'primary'
    | 'secondary'
    | 'destructive'
    | 'ghost'
    | 'link'

export type ButtonSize =
    | 'default'
    | 'xs'
    | 'sm'
    | 'lg'
    | 'icon'
    | 'icon-xs'
    | 'icon-sm'
    | 'icon-lg'
