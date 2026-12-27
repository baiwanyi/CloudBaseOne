/**
 * 属性管理页：维护属性分组、属性定义与预设值，并按分组筛选属性列表。
 * 复用约定：数据与操作回调由 useAttributes 提供，子组件位于页面私有 layout/，预设值取自属性列表。
 * 关键约束：页面级错误统一经 AppMessage 展示；写操作需 product:update 权限并由后端校验。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@components/ui/card'
import { useAttributes } from './hook/useAttributes'
import { AttributeDialog } from './layout/AttributeDialog'
import { AttributeGroupDialog } from './layout/AttributeGroupDialog'
import { AttributeGroupsTable } from './layout/AttributeGroupsTable'
import { AttributesTable } from './layout/AttributesTable'
import { PresetValuesDialog } from './layout/PresetValuesDialog'
import type { ReactElement } from 'react'

export default function AttributesPage(): ReactElement {
    const {
        groups,
        attributes,
        selectedGroupId,
        setSelectedGroupId,
        isLoading,
        error,
        isGroupOpen,
        editingGroup,
        groupForm,
        updateGroupForm,
        openCreateGroup,
        openEditGroup,
        closeGroupDialog,
        handleSubmitGroup,
        handleToggleGroupStatus,
        handleDeleteGroup,
        isAttrOpen,
        editingAttr,
        attrForm,
        updateAttrForm,
        openCreateAttr,
        openEditAttr,
        closeAttrDialog,
        handleSubmitAttr,
        handleToggleAttrStatus,
        handleDeleteAttr,
        valueAttribute,
        openValues,
        closeValues,
        valueForm,
        updateValueForm,
        handleAddValue,
        handleDeleteValue,
        isPending,
        isDeleting,
        isValuePending,
        actionError,
        clearActionError,
    } = useAttributes()
    const selectedGroup = groups.find((group) => group.id === selectedGroupId) ?? null
    const pageMessage = error ?? actionError
    const defaultGroupId = selectedGroupId ?? groups[0]?.id ?? 0
    const presetValues = valueAttribute?.presetValues ?? []

    const handleOpenValues = (item: Parameters<typeof openValues>[0]): void => {
        clearActionError()
        openValues(item)
    }

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>属性管理</AppTitle>
                <AppAction>
                    <Button
                        variant="outline"
                        disabled={groups.length === 0}
                        onClick={() => openCreateAttr(defaultGroupId)}
                    >
                        新建属性
                    </Button>
                    <Button onClick={openCreateGroup}>新建分组</Button>
                </AppAction>
                <AppDescription>管理属性分组、属性定义及预设值</AppDescription>
            </AppHeader>
            {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            <AppContent>
                <Card>
                    <CardHeader>
                        <CardTitle>属性分组</CardTitle>
                    </CardHeader>
                    <CardContent>
                        <AttributeGroupsTable
                            groups={groups}
                            selectedGroupId={selectedGroupId}
                            isLoading={isLoading}
                            isMutating={isDeleting || isPending}
                            onSelectGroup={setSelectedGroupId}
                            onEdit={openEditGroup}
                            onToggleStatus={handleToggleGroupStatus}
                            onDelete={handleDeleteGroup}
                        />
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader>
                        <CardTitle>
                            {selectedGroup === null ? '属性定义' : `属性定义 - ${selectedGroup.name}`}
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <AttributesTable
                            rows={attributes}
                            groups={groups}
                            isLoading={isLoading}
                            isMutating={isDeleting || isPending}
                            onEdit={openEditAttr}
                            onToggleStatus={handleToggleAttrStatus}
                            onOpenValues={handleOpenValues}
                            onDelete={handleDeleteAttr}
                        />
                    </CardContent>
                </Card>
                <AttributeGroupDialog
                    open={isGroupOpen}
                    editing={editingGroup}
                    formData={groupForm}
                    isSubmitting={isPending}
                    onFormChange={updateGroupForm}
                    onSubmit={handleSubmitGroup}
                    onClose={closeGroupDialog}
                />
                <AttributeDialog
                    open={isAttrOpen}
                    editing={editingAttr}
                    formData={attrForm}
                    groups={groups}
                    isSubmitting={isPending}
                    onFormChange={updateAttrForm}
                    onSubmit={handleSubmitAttr}
                    onClose={closeAttrDialog}
                />
                <PresetValuesDialog
                    open={valueAttribute !== null}
                    attribute={valueAttribute}
                    values={presetValues}
                    valueForm={valueForm}
                    isLoading={isLoading}
                    isPending={isValuePending}
                    onFormChange={updateValueForm}
                    onAdd={handleAddValue}
                    onRemove={handleDeleteValue}
                    onClose={closeValues}
                />
            </AppContent>
        </AppPage>
    )
}
