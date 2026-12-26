/**
 * 会员管理页：按关键词分页查询会员，并查看会员资料、三条账本余额与流水。
 * 复用约定：数据与分页回调由 useMembers 提供，表格与详情弹窗为页面私有布局组件。
 * 关键约束：页面级查询错误经 AppMessage 展示；本页只读。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { PaginationBar } from '@packages/blocks/PaginationBar'
import { useMembers } from './hook/useMembers'
import { MemberDetailDialog } from './layout/MemberDetailDialog'
import { MembersTable } from './layout/MembersTable'
import type { ReactElement } from 'react'

export default function MembersPage(): ReactElement {
    const {
        members,
        isLoading,
        error,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        selectedMemberId,
        setSelectedMemberId,
        detail,
        isDetailLoading,
        ledgerKind,
        setLedgerKind,
        ledgerPage,
        setLedgerPage,
        ledgerTotalPages,
        ledgerView,
        isLedgerLoading,
    } = useMembers()
    return (
        <AppPage>
            <AppHeader>
                <AppTitle>会员管理</AppTitle>
                <AppDescription>查看会员档案、成长值/积分/储值三条独立账本余额与流水</AppDescription>
            </AppHeader>
            {error !== null && <AppMessage title={error} variant="destructive" />}
            <AppContent>
                <MembersTable
                    rows={members}
                    isLoading={isLoading}
                    keyword={keyword}
                    onKeywordChange={setKeyword}
                    onViewDetail={setSelectedMemberId}
                />
                <PaginationBar page={page} totalPages={totalPages} isDisabled={isLoading} onPageChange={setPage} />
                <MemberDetailDialog
                    open={selectedMemberId !== null}
                    detail={detail}
                    isLoading={isDetailLoading}
                    ledgerKind={ledgerKind}
                    ledgerView={ledgerView}
                    isLedgerLoading={isLedgerLoading}
                    ledgerPage={ledgerPage}
                    ledgerTotalPages={ledgerTotalPages}
                    onLedgerKindChange={setLedgerKind}
                    onLedgerPageChange={setLedgerPage}
                    onClose={() => setSelectedMemberId(null)}
                />
            </AppContent>
        </AppPage>
    )
}
