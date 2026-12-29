/**
 * 轮播展示设置弹窗：编辑客户故事图片的配图、角标、链接、作者与排序字段。
 * 复用约定：复用 MediaPickerDialog 的 story 模块上传与选图能力，回传 MediaItem 后写入图片地址与文件 ID。
 * 关键约束：提交由页面 Hook 的 zod 校验与 carouselMeta 端点二次校验；提交期间禁用保存防重入。
 */
'use client'

import { useState, type Dispatch, type ReactElement, type SetStateAction, type SubmitEvent } from 'react'
import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Label } from '@components/ui/label'
import { MediaPickerDialog } from '@packages/components/MediaPickerDialog'
import type { MediaItem } from '@packages/contracts'
import type { LoginCarouselFormData } from '../LoginCarousel.types'

interface LoginCarouselEditorDialogProps {
    isOpen: boolean
    isPending: boolean
    formData: LoginCarouselFormData
    onOpenChange: (open: boolean) => void
    onFormDataChange: Dispatch<SetStateAction<LoginCarouselFormData>>
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    onCancel: () => void
}

export function LoginCarouselEditorDialog({
    isOpen,
    isPending,
    formData,
    onOpenChange,
    onFormDataChange,
    onSubmit,
    onCancel,
}: LoginCarouselEditorDialogProps): ReactElement {
    const { t } = useTranslation()
    const [isPickerOpen, setPickerOpen] = useState(false)

    const handleSelectImage = (item: MediaItem): void => {
        onFormDataChange((prev) => ({ ...prev, imageUrl: item.url, imageFileId: item.id }))
        setPickerOpen(false)
    }

    const updateField = <K extends keyof LoginCarouselFormData>(key: K, value: LoginCarouselFormData[K]): void => {
        onFormDataChange((prev) => ({ ...prev, [key]: value }))
    }

    return (
        <>
            <Dialog open={isOpen} onOpenChange={onOpenChange}>
                <DialogContent className="max-h-[85vh] overflow-y-auto">
                    <DialogHeader><DialogTitle>轮播设置</DialogTitle></DialogHeader>
                    <form className="flex flex-col gap-3" onSubmit={onSubmit}>
                        <div className="space-y-1">
                            <Label>轮播配图</Label>
                            {formData.imageUrl.length > 0 && (
                                <img src={formData.imageUrl} alt="轮播配图预览" className="h-32 w-full rounded-md object-cover" />
                            )}
                            <Button type="button" variant="outline" onClick={() => setPickerOpen(true)}>
                                {formData.imageUrl.length > 0 ? '重新选择图片' : '选择或上传图片'}
                            </Button>
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-badge">角标</Label>
                            <Input id="carousel-badge" value={formData.badge} placeholder="客户故事" onChange={(event) => updateField('badge', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-emphasis">标题强调词</Label>
                            <Input id="carousel-emphasis" value={formData.emphasisText} placeholder="标题中需高亮的片段" onChange={(event) => updateField('emphasisText', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-link">跳转链接</Label>
                            <Input id="carousel-link" value={formData.linkUrl} placeholder="/content/posts 或 https://..." onChange={(event) => updateField('linkUrl', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-link-label">按钮文案</Label>
                            <Input id="carousel-link-label" value={formData.linkLabel} placeholder="查看案例" onChange={(event) => updateField('linkLabel', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-author">作者名称</Label>
                            <Input id="carousel-author" value={formData.authorName} placeholder="@WorkBuddy" onChange={(event) => updateField('authorName', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-avatar">作者头像地址</Label>
                            <Input id="carousel-avatar" value={formData.authorAvatarUrl} placeholder="https://..." onChange={(event) => updateField('authorAvatarUrl', event.target.value)} />
                        </div>
                        <div className="space-y-1">
                            <Label htmlFor="carousel-sort">排序值</Label>
                            <Input
                                id="carousel-sort"
                                type="number"
                                value={formData.sortOrder}
                                onChange={(event) => updateField('sortOrder', Number.parseInt(event.target.value || '0', 10) || 0)}
                            />
                        </div>
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={onCancel}>{t('common.cancel')}</Button>
                            <Button type="submit" disabled={isPending}>{t('common.save')}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
            <MediaPickerDialog
                open={isPickerOpen}
                module="story"
                onOpenChange={setPickerOpen}
                onSelect={handleSelectImage}
            />
        </>
    )
}
