/**
 * 模板设置面板：选择激活内置模板、上传并激活模板 zip、查看模板版本与预检结果。
 * 复用约定：内置模板清单静态声明，激活经 useSiteTemplates 调后端一键完成；表单状态局部管理。
 * 关键约束：内置模板由后端直读函数产物目录执行三步预检；上传包需含 template.json 与 index.html，禁止内联脚本与事件属性。
 */
'use client'

import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { Input } from '@components/ui/input'
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from '@components/ui/item'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import { Image } from '@packages/components/Image'
import type { SiteTemplateItem } from '@packages/contracts'
import type { ReactElement, SubmitEvent } from 'react'

/** 内置模板选项：预览图部署在静态托管 /templates/{name}/ 下，激活由后端直读函数产物模板目录完成 */
interface BuiltinTemplateOption {
    name: string
    version: string
    label: string
}

const BUILTIN_TEMPLATES: readonly BuiltinTemplateOption[] = Object.freeze([
    { name: 'qingzhou', version: '1.0.0', label: '晴昼 · Qingzhou' },
    { name: 'sujian', version: '1.0.0', label: '素笺 · Sujian' },
])

export interface TemplatePanelProps {
    templates: SiteTemplateItem[]
    isPending: boolean
    precheckMessage: string | null
    onClearPrecheck: () => void
    onActivateBuiltin: (input: { name: string }) => void
    onUpload: (file: File, name: string, version: string) => void
    onActivate: (templateId: number) => void
    onDelete: (templateId: number) => void
}

export const TemplatePanel = ({
    templates,
    isPending,
    precheckMessage,
    onClearPrecheck,
    onActivateBuiltin,
    onUpload,
    onActivate,
    onDelete,
}: TemplatePanelProps): ReactElement => {
    const { t } = useTranslation()
    const [name, setName] = useState('qingzhou')
    const [version, setVersion] = useState('1.0.0')
    const [file, setFile] = useState<File | null>(null)

    const handleSubmit = (event: SubmitEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (file !== null) onUpload(file, name.trim(), version.trim())
    }

    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">{t('sites.templates.builtin')}</h3>
                <ItemGroup>
                    {BUILTIN_TEMPLATES.map((template) => {
                        const isActive = templates.some(
                            (item) => item.name === template.name && item.status === 'active',
                        )
                        return (
                            <Item
                                key={template.name}
                                variant="outline"
                                className={isActive ? 'border-primary/60 bg-primary/5' : undefined}
                            >
                                <ItemMedia>
                                    <Image
                                        src={`/templates/${template.name}/preview.jpg`}
                                        alt={`${template.label} 预览`}
                                        aspect="square"
                                        className="w-28 rounded-md border"
                                    />
                                </ItemMedia>
                                <ItemContent>
                                    <ItemTitle className="flex items-center gap-2">
                                        <span>{template.label}</span>
                                        {isActive && (
                                            <Badge variant="secondary">{t('sites.templates.activated')}</Badge>
                                        )}
                                    </ItemTitle>
                                    <ItemDescription>
                                        {template.name}@{template.version}
                                    </ItemDescription>
                                </ItemContent>
                                <ItemActions>
                                    {!isActive && (
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            disabled={isPending}
                                            onClick={() => onActivateBuiltin(template)}
                                        >
                                            {t('sites.templates.activate')}
                                        </Button>
                                    )}
                                </ItemActions>
                            </Item>
                        )
                    })}
                </ItemGroup>
            </div>
            <form className="flex max-w-2xl flex-col gap-3" onSubmit={handleSubmit}>
                <h3 className="text-base font-medium">{t('sites.templates.upload')}</h3>
                <p className="text-xs text-muted-foreground">{t('sites.templates.uploadHelp')}</p>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="tpl-name">
                            {t('sites.templates.name')}
                        </label>
                        <Input id="tpl-name" value={name} onChange={(event) => setName(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="tpl-version">
                            {t('sites.templates.version')}
                        </label>
                        <Input id="tpl-version" value={version} onChange={(event) => setVersion(event.target.value)} />
                    </div>
                </div>
                <Input
                    type="file"
                    accept=".zip,application/zip"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
                <div>
                    <Button type="submit" disabled={isPending || file === null}>
                        {t('sites.action.uploadActivate')}
                    </Button>
                </div>
            </form>
            {precheckMessage !== null && (
                <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span>{precheckMessage}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onClearPrecheck}>
                        {t('common.close')}
                    </Button>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">{t('sites.templates.versions')}</h3>
                {templates.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('sites.templates.empty')}</p>
                ) : (
                    templates.map((item) => (
                        <div
                            key={item.id}
                            className={`flex items-center justify-between rounded-md border px-3 py-2 text-sm ${item.status === 'active' ? 'border-primary/60 bg-primary/5' : ''}`}
                        >
                            <div className="flex items-center gap-2">
                                <span>
                                    {item.name}@{item.version}
                                </span>
                                {item.status === 'active' && (
                                    <Badge variant="secondary">{t('sites.templates.activated')}</Badge>
                                )}
                            </div>
                            <div className="flex items-center gap-2">
                                {item.status !== 'active' && (
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        disabled={isPending}
                                        onClick={() => onActivate(item.id)}
                                    >
                                        {t('sites.templates.activate')}
                                    </Button>
                                )}
                                {item.status !== 'active' && (
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        disabled={isPending}
                                        onClick={() => onDelete(item.id)}
                                    >
                                        {t('common.delete')}
                                    </Button>
                                )}
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    )
}
