/**
 * 系统配置新增/编辑弹窗：新增时先选分类再选未创建配置项，按值类型渲染填写控件。
 * 复用约定：由 OptionsPage 注入目录、选择状态与表单回调，错误文案就近展示在弹窗内。
 * 关键约束：编辑时禁止修改键名与分类；secret 类型留空表示保持原密文，提交期间禁用按钮防重入。
 */
'use client'

import { useTranslation } from '@apps/hooks'
import { Button } from '@components/ui/button'
import { Checkbox } from '@components/ui/checkbox'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@components/ui/dialog'
import { Input } from '@components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@components/ui/select'
import { Textarea } from '@components/ui/textarea'
import type { OptionValueTypeName } from '@packages/contracts'
import type { OptionCatalogGroup } from '../optionCatalog'
import type { EditorState, OptionFormData } from '../Options.types'
import type { ReactElement, SubmitEvent } from 'react'

interface OptionValueFieldProps {
    valueType: OptionValueTypeName
    value: string
    candidates: readonly string[]
    isSecret: boolean
    onChange: (value: string) => void
}

function OptionValueField({ valueType, value, candidates, isSecret, onChange }: OptionValueFieldProps): ReactElement {
    const { t } = useTranslation()
    const options = candidates.includes(value) || value.length === 0 ? candidates : [value, ...candidates]

    if (valueType === 'text') {
        return <Textarea value={value} onChange={(event) => onChange(event.target.value)} required />
    }
    if (valueType === 'secret') {
        return (
            <Input
                type="password"
                value={value}
                onChange={(event) => onChange(event.target.value)}
                required={!isSecret}
            />
        )
    }
    if (valueType === 'number') {
        return <Input type="number" value={value} onChange={(event) => onChange(event.target.value)} required />
    }
    if (valueType === 'select') {
        return (
            <Select
                items={options.map((candidate) => ({ value: candidate, label: candidate }))}
                value={value.length > 0 ? value : undefined}
                onValueChange={(next) => {
                    if (next !== null) onChange(next)
                }}
            >
                <SelectTrigger className="w-full">
                    <SelectValue placeholder={t('options.label.value')} />
                </SelectTrigger>
                <SelectContent>
                    {options.map((candidate) => (
                        <SelectItem key={candidate} value={candidate}>
                            {candidate}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        )
    }
    if (valueType === 'multi_select') {
        const selected = value
            .split(',')
            .map((item) => item.trim())
            .filter((item) => item.length > 0)
        const handleToggle = (candidate: string): void => {
            const next = selected.includes(candidate)
                ? selected.filter((item) => item !== candidate)
                : [...selected, candidate]
            onChange(next.join(','))
        }
        return (
            <div className="flex flex-wrap gap-3">
                {options.map((candidate) => (
                    <label key={candidate} className="flex items-center gap-2 text-sm">
                        <Checkbox
                            checked={selected.includes(candidate)}
                            onCheckedChange={() => handleToggle(candidate)}
                        />
                        <span>{candidate}</span>
                    </label>
                ))}
            </div>
        )
    }
    return <Input value={value} onChange={(event) => onChange(event.target.value)} required />
}

interface OptionEditorDialogProps {
    open: boolean
    editing: EditorState | null
    catalog: readonly OptionCatalogGroup[]
    categoryKey: string
    definitionKey: string
    formData: OptionFormData
    error: string | null
    isSubmitting: boolean
    onCategoryChange: (key: string) => void
    onDefinitionChange: (key: string) => void
    onFormValueChange: (value: string) => void
    onFormIsPublicChange: (isPublic: boolean) => void
    onSubmit: (event: SubmitEvent<HTMLFormElement>) => void
    onClose: () => void
}

export const OptionEditorDialog = ({
    open,
    editing,
    catalog,
    categoryKey,
    definitionKey,
    formData,
    error,
    isSubmitting,
    onCategoryChange,
    onDefinitionChange,
    onFormValueChange,
    onFormIsPublicChange,
    onSubmit,
    onClose,
}: OptionEditorDialogProps): ReactElement => {
    const { t } = useTranslation()
    const activeGroup = catalog.find((group) => group.key === categoryKey) ?? catalog[0] ?? null

    return (
        <Dialog
            open={open}
            onOpenChange={(nextOpen) => {
                if (!nextOpen) onClose()
            }}
        >
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{editing ? t('common.edit') : t('common.create')}</DialogTitle>
                </DialogHeader>
                <form className="flex flex-col gap-4" onSubmit={onSubmit}>
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    {editing === null ? (
                        catalog.length === 0 ? (
                            <p className="text-sm text-muted-foreground">{t('options.emptyCatalog')}</p>
                        ) : (
                            <>
                                <div className="flex flex-col gap-1">
                                    <span className="text-sm text-muted-foreground">{t('options.label.category')}</span>
                                    <Select
                                        items={catalog.map((group) => ({ value: group.key, label: group.title }))}
                                        value={activeGroup?.key}
                                        onValueChange={(next) => {
                                            if (next !== null) onCategoryChange(next)
                                        }}
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {catalog.map((group) => (
                                                <SelectItem key={group.key} value={group.key}>
                                                    {group.title}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <span className="text-sm text-muted-foreground">
                                        {t('options.label.definition')}
                                    </span>
                                    <Select
                                        items={(activeGroup?.items ?? []).map((definition) => ({
                                            value: definition.key,
                                            label: definition.desc,
                                        }))}
                                        value={definitionKey}
                                        onValueChange={(next) => {
                                            if (next !== null) onDefinitionChange(next)
                                        }}
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {activeGroup?.items.map((definition) => (
                                                <SelectItem key={definition.key} value={definition.key}>
                                                    {definition.desc}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                {formData.desc.length > 0 && (
                                    <p className="text-xs text-muted-foreground">{formData.desc}</p>
                                )}
                            </>
                        )
                    ) : (
                        <div className="flex flex-col gap-1">
                            <span className="text-sm text-muted-foreground">{t('options.label.key')}</span>
                            <Input value={formData.key} disabled />
                        </div>
                    )}
                    <div className="flex flex-col gap-1">
                        <span className="text-sm text-muted-foreground">
                            {t('options.label.value')} · {t(`options.type.${formData.valueType}`)}
                        </span>
                        <OptionValueField
                            valueType={formData.valueType}
                            value={formData.value}
                            candidates={formData.candidates}
                            isSecret={editing?.isSecret === true}
                            onChange={onFormValueChange}
                        />
                        {editing?.isSecret === true && (
                            <p className="text-xs text-muted-foreground">{t('options.secretHint')}</p>
                        )}
                    </div>
                    {editing === null && formData.valueType !== 'secret' && (
                        <label className="flex items-center gap-2 text-sm">
                            <Checkbox
                                checked={formData.isPublic}
                                onCheckedChange={(checked) => onFormIsPublicChange(checked === true)}
                            />
                            <span>公开读取（允许匿名通过公开配置端点读取）</span>
                        </label>
                    )}
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>
                            {t('common.cancel')}
                        </Button>
                        <Button type="submit" disabled={isSubmitting || (editing === null && catalog.length === 0)}>
                            {t('common.save')}
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}
