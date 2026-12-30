/**
 * 创建站点弹窗：登记站点标识、名称、站点公有桶与私有桶及独立域名。
 * 复用约定：表单状态由 useSites 注入，提交与关闭回调由父层提供；弹窗复用 @packages/components/Dialog。
 * 关键约束：桶名须与函数配置一致；提交期间禁用按钮。
 */
'use client'

import { Input } from '@components/ui/input'
import { Button } from '@packages/components/Button'
import { Dialog } from '@packages/components/Dialog'
import type { SiteCreateFormData } from '../SiteList.types'
import type { FormEvent, ReactElement } from 'react'

export interface SiteCreateDialogProps {
    open: boolean
    formData: SiteCreateFormData
    isSubmitting: boolean
    onFormChange: (patch: Partial<SiteCreateFormData>) => void
    onSubmit: () => void
    onClose: () => void
}

export const SiteCreateDialog = ({
    open,
    formData,
    isSubmitting,
    onFormChange,
    onSubmit,
    onClose,
}: SiteCreateDialogProps): ReactElement => {
    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        onSubmit()
    }
    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
            title="创建静态站点"
            showFooter={false}
            isContentScrollable={false}
        >
            <form className="flex flex-col gap-3" onSubmit={handleSubmit}>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-slug">
                            站点标识 *
                        </label>
                        <Input
                            id="site-slug"
                            placeholder="main"
                            value={formData.slug}
                            onChange={(event) => onFormChange({ slug: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-name">
                            站点名称 *
                        </label>
                        <Input
                            id="site-name"
                            value={formData.name}
                            onChange={(event) => onFormChange({ name: event.target.value })}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-domain">
                            独立域名
                        </label>
                        <Input
                            id="site-domain"
                            placeholder="example.com"
                            value={formData.domain}
                            onChange={(event) => onFormChange({ domain: event.target.value })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="site-cdn">
                            云存储公开域名
                        </label>
                        <Input
                            id="site-cdn"
                            value={formData.cdnDomain}
                            onChange={(event) => onFormChange({ cdnDomain: event.target.value })}
                        />
                    </div>
                </div>
                <div className="flex flex-col-reverse sm:flex-row sm:justify-end sm:gap-x-2">
                    <Button type="button" variant="outline" onClick={onClose}>
                        取消
                    </Button>
                    <Button type="submit" disabled={isSubmitting}>
                        创建
                    </Button>
                </div>
            </form>
        </Dialog>
    )
}
