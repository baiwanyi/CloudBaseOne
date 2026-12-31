/**
 * 模板设置面板：上传并激活模板 zip、查看模板版本与预检结果。
 * 复用约定：表单状态局部管理，数据与操作由 useSiteTemplates 注入。
 * 关键约束：模板包需含 template.json 与 index.html；禁止内联脚本与事件属性，激活前执行三步预检。
 */
'use client'

import { useState } from 'react'
import { Input } from '@components/ui/input'
import { Badge } from '@packages/components/Badge'
import { Button } from '@packages/components/Button'
import type { SiteTemplateItem } from '@packages/contracts'
import type { FormEvent, ReactElement } from 'react'

export interface TemplatePanelProps {
    templates: SiteTemplateItem[]
    activeTemplateId: number | null
    isPending: boolean
    precheckMessage: string | null
    onClearPrecheck: () => void
    onUpload: (file: File, name: string, version: string) => void
    onActivate: (templateId: number) => void
    onDelete: (templateId: number) => void
}

export const TemplatePanel = ({
    templates, activeTemplateId, isPending, precheckMessage, onClearPrecheck, onUpload, onActivate, onDelete,
}: TemplatePanelProps): ReactElement => {
    const [name, setName] = useState('qingzhou')
    const [version, setVersion] = useState('1.0.0')
    const [file, setFile] = useState<File | null>(null)

    const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
        event.preventDefault()
        if (file !== null) onUpload(file, name.trim(), version.trim())
    }

    return (
        <div className="flex flex-col gap-6">
            <form className="flex max-w-2xl flex-col gap-3" onSubmit={handleSubmit}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                    <h3 className="text-base font-medium">上传模板包</h3>
                    <div className="flex items-center gap-2">
                        <a className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-sm hover:bg-accent"
                            href="/templates/qingzhou.zip" download="qingzhou-template.zip">晴昼 · Qingzhou</a>
                        <a className="inline-flex h-8 items-center justify-center rounded-md border px-3 text-sm hover:bg-accent"
                            href="/templates/sujian.zip" download="sujian-template.zip">素笺 · Sujian</a>
                    </div>
                </div>
                <p className="text-xs text-muted-foreground">
                    模板包为 zip，根含 template.json、index.html、可选 archive/post/page/404.html、partials/ 与 assets/；资源统一经 /theme/{'{templateId}'}/ 引用。
                </p>
                <div className="grid grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="tpl-name">模板名称</label>
                        <Input id="tpl-name" value={name} onChange={(event) => setName(event.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-sm text-muted-foreground" htmlFor="tpl-version">版本</label>
                        <Input id="tpl-version" value={version} onChange={(event) => setVersion(event.target.value)} />
                    </div>
                </div>
                <Input type="file" accept=".zip,application/zip"
                    onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
                <div>
                    <Button type="submit" disabled={isPending || file === null}>上传并激活</Button>
                </div>
            </form>
            {precheckMessage !== null && (
                <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                    <span>{precheckMessage}</span>
                    <Button type="button" variant="ghost" size="sm" onClick={onClearPrecheck}>关闭</Button>
                </div>
            )}
            <div className="flex flex-col gap-2">
                <h3 className="text-base font-medium">模板版本</h3>
                {templates.length === 0 ? (
                    <p className="text-sm text-muted-foreground">暂无模板版本</p>
                ) : templates.map((item) => (
                    <div key={item.id} className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                        <div className="flex items-center gap-2">
                            <span>{item.name}@{item.version}</span>
                            {item.id === activeTemplateId && <Badge variant="secondary">已激活</Badge>}
                        </div>
                        <div className="flex items-center gap-2">
                            {item.id !== activeTemplateId && (
                                <Button size="sm" variant="outline" disabled={isPending} onClick={() => onActivate(item.id)}>激活</Button>
                            )}
                            {item.status !== 'active' && (
                                <Button size="sm" variant="ghost" disabled={isPending} onClick={() => onDelete(item.id)}>删除</Button>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}
