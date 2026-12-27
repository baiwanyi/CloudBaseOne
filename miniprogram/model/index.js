/**
 * 小程序端侧枚举与状态常量：与 packages/contracts 及服务端状态机保持同口径。
 * 复用约定：页面与 services 只引用本模块常量，不硬编码魔法值；文案展示复用 utils/format。
 * 关键约束：订单渠道以数据库 CHECK 约束为准，含 COLLECTION；库存三态由服务端下发，端侧不缓存。
 */

export const CODE_TYPES = {
    MALL: 'MALL',
    MERCHANT_HOME: 'MERCHANT_HOME',
    CUSTOMER_QUOTE: 'CUSTOMER_QUOTE',
    AGENT_SCENE: 'AGENT_SCENE',
    COLLECTION: 'COLLECTION',
}

export const ORDER_CHANNELS = {
    POS: 'POS',
    DELIVERY: 'DELIVERY',
    MALL: 'MALL',
    COLLECTION: 'COLLECTION',
}

export const ORDER_STATUS = {
    PENDING_PAY: 'PENDING_PAY',
    PENDING_SHIP: 'PENDING_SHIP',
    SHIPPED: 'SHIPPED',
    COMPLETED: 'COMPLETED',
    CANCELLED: 'CANCELLED',
    REFUNDING: 'REFUNDING',
    REFUNDED: 'REFUNDED',
}

export const STOCK_STATE = {
    SUFFICIENT: 'SUFFICIENT',
    LOW: 'LOW',
    SOLD_OUT: 'SOLD_OUT',
}

export const EMPTY_REASONS = {
    NO_SCENE: 'NO_SCENE',
    NO_PRODUCTS: 'NO_PRODUCTS',
    NO_RESULTS: 'NO_RESULTS',
}

export const HOME_MODULES = ['banner', 'notice', 'categories', 'new_products', 'recommend', 'hot_sale', 'menu']
