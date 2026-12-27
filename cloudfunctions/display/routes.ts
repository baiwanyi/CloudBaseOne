/**
 * 外向屏轮播路由：管理端读写配置；播放端通过常驻服务单条 WebSocket 获取状态与轮播配置。
 * 复用约定：路由路径与 pathPrefix=/display 拼接后对应 display.contracts 端点；入参经 zod 校验并归一 400。
 * 关键约束：管理端点按 content:read / content:update 鉴权，租户由守卫回填。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { PermissionCode } from '@packages/contracts'
import { DisplayRequestError, okResult, type DisplayPayload } from './lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    requireTenant,
    type DisplayScope,
} from './middleware'
import type { DisplayRpc } from './lib/rpc'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'

export type DisplayRoute = RouteDefinition<DisplayScope, DisplayPayload>

/** 函数内路由路径：与 pathPrefix=/display 拼接后对应契约端点 */
export const DISPLAY_PATHS = {
    adminList: '/admin/playlists',
    adminSave: '/admin/playlists/save',
    adminDelete: '/admin/playlists/delete',
} as const

const saveSchema = z.object({
    playlistId: z.number().int().positive().nullable().optional(),
    storeId: z.number().int().positive().nullable().optional(),
    name: z.string().trim().min(1, '轮播名称不能为空').max(128),
    playMode: z.enum(['ORDER', 'RANDOM']),
    transition: z.enum(['FADE', 'SLIDE', 'NONE']),
    intervalSeconds: z.number().int().min(1).max(120),
    isEnabled: z.boolean().default(true),
    fileIds: z.array(z.number().int().positive()).max(50).default([]),
})

const deleteSchema = z.object({ id: z.number().int().positive() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    rawBody: string,
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(rawBody))
    if (result.success) return result.data
    throw new DisplayRequestError(400, 'PARAMS_INVALID', '请求参数不合法')
}

/** 装配管理面与公开面全部路由 */
export function buildRoutes(rpc: DisplayRpc): readonly DisplayRoute[] {
    return [
        {
            method: 'POST',
            path: DISPLAY_PATHS.adminList,
            guards: [
                createCidrGuard(),
                createJsonGuard(),
                createRateGuard('read'),
                createSessionGuard(PermissionCode.CONTENT_READ),
                createTenantGuard(),
            ],
            handler: async (ctx): Promise<DispatchResult<DisplayPayload>> =>
                okResult(ctx.scope, await rpc.adminList(requireTenant(ctx.scope)), 'display.admin.list'),
        },
        {
            method: 'POST',
            path: DISPLAY_PATHS.adminSave,
            guards: [
                createCidrGuard(),
                createJsonGuard(),
                createRateGuard('write'),
                createSessionGuard(PermissionCode.CONTENT_UPDATE),
                createTenantGuard(),
            ],
            handler: async (ctx): Promise<DispatchResult<DisplayPayload>> => {
                const input = parseBody(saveSchema, ctx.request.rawBody)
                const result = await rpc.save(requireTenant(ctx.scope), {
                    playlistId: input.playlistId ?? null,
                    storeId: input.storeId ?? null,
                    name: input.name,
                    playMode: input.playMode,
                    transition: input.transition,
                    intervalSeconds: input.intervalSeconds,
                    isEnabled: input.isEnabled,
                    fileIds: input.fileIds,
                })
                return okResult(ctx.scope, result, 'display.admin.save')
            },
        },
        {
            method: 'POST',
            path: DISPLAY_PATHS.adminDelete,
            guards: [
                createCidrGuard(),
                createJsonGuard(),
                createRateGuard('write'),
                createSessionGuard(PermissionCode.CONTENT_UPDATE),
                createTenantGuard(),
            ],
            handler: async (ctx): Promise<DispatchResult<DisplayPayload>> => {
                const input = parseBody(deleteSchema, ctx.request.rawBody)
                const result = await rpc.remove(requireTenant(ctx.scope), input.id)
                return okResult(ctx.scope, result, 'display.admin.delete')
            },
        },
    ]
}
