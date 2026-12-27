/**
 * 业务字典单元测试：校验订单七态、订单渠道与场景码类型的取值与判定。
 * 复用约定：直接调用云函数侧自包含的订单、商品类型与场景契约导出。
 * 关键约束：非法值不得被判为合法枚举；状态标签须覆盖全部状态码。
 */
import { describe, expect, it } from 'vitest'
import {
    isOrderChannel,
    isOrderStatus,
    ORDER_CHANNELS,
    ORDER_STATUSES,
    ORDER_STATUS_LABELS,
} from '../cloudfunctions/order/order.types'
import { isMallChannel, MALL_CHANNELS, toMallChannel } from '../cloudfunctions/product/product.types'
import { isSceneCodeType, SCENE_CODE_LENGTH, SCENE_CODE_TYPES } from '../cloudfunctions/scene/scene.contracts'

describe('订单字典', () => {
    it('状态码固定 1 至 7 且标签齐全', () => {
        expect(ORDER_STATUSES).toEqual([1, 2, 3, 4, 5, 6, 7])
        for (const status of ORDER_STATUSES) {
            expect(ORDER_STATUS_LABELS[status].length).toBeGreaterThan(0)
        }
        expect(ORDER_STATUS_LABELS[1]).toBe('待付款')
        expect(ORDER_STATUS_LABELS[7]).toBe('已取消')
    })

    it('状态判定拒绝非法值', () => {
        expect(isOrderStatus(1)).toBe(true)
        expect(isOrderStatus(7)).toBe(true)
        expect(isOrderStatus(0)).toBe(false)
        expect(isOrderStatus(8)).toBe(false)
        expect(isOrderStatus('1')).toBe(false)
        expect(isOrderStatus(1.5)).toBe(false)
        expect(isOrderStatus(null)).toBe(false)
    })

    it('渠道固定五类且判定拒绝非法值', () => {
        expect(ORDER_CHANNELS).toEqual(['POS', 'ORDERING', 'MALL', 'TAKEOUT', 'COLLECTION'])
        expect(isOrderChannel('MALL')).toBe(true)
        expect(isOrderChannel('POS')).toBe(true)
        expect(isOrderChannel('WECHAT')).toBe(false)
        expect(isOrderChannel('mall')).toBe(false)
        expect(isOrderChannel('')).toBe(false)
        expect(isOrderChannel(1)).toBe(false)
    })
})

describe('商品商城频道字典', () => {
    it('频道固定三类且判定拒绝非法值', () => {
        expect(MALL_CHANNELS).toEqual(['GENERAL', 'SEASONAL', 'CUSTOM'])
        expect(isMallChannel('GENERAL')).toBe(true)
        expect(isMallChannel('CUSTOM')).toBe(true)
        expect(isMallChannel('general')).toBe(false)
        expect(isMallChannel('UNKNOWN')).toBe(false)
        expect(isMallChannel(null)).toBe(false)
        expect(toMallChannel('seasonal')).toBe('GENERAL')
        expect(toMallChannel('SEASONAL')).toBe('SEASONAL')
    })
})

describe('场景码字典', () => {
    it('短码长度为 6 且类型固定五类', () => {
        expect(SCENE_CODE_LENGTH).toBe(6)
        expect(SCENE_CODE_TYPES).toHaveLength(5)
        expect(SCENE_CODE_TYPES).toContain('MERCHANT_HOME')
        expect(SCENE_CODE_TYPES).toContain('CUSTOMER_QUOTE')
        expect(SCENE_CODE_TYPES).toContain('AGENT_SCENE')
        expect(SCENE_CODE_TYPES).toContain('COLLECTION')
        expect(SCENE_CODE_TYPES).toContain('MALL')
    })

    it('类型判定拒绝非法值', () => {
        expect(isSceneCodeType('MERCHANT_HOME')).toBe(true)
        expect(isSceneCodeType('mall')).toBe(false)
        expect(isSceneCodeType('UNKNOWN')).toBe(false)
        expect(isSceneCodeType('')).toBe(false)
        expect(isSceneCodeType(null)).toBe(false)
    })
})
