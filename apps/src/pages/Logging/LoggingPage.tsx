/**
 * 日志审计控制台页面：按操作、错误、安全与登录四类查看脱敏日志，支持筛选、详情 Diff 与 CSV 导出。
 * 复用约定：数据与操作由 useOperationLogs 统一提供，展示结构由 layout/ 子组件承载；
 * 列表卡片与分页由 @packages/components/DataTable 承载，筛选输入经 filterHeader 注入表格头部操作插槽。
 * 关键约束：仅展示后端白名单 DTO；页面级错误合并为单一 pageMessage 由 AppMessage 承载；导出受服务端鉴权与限流约束。
 */
'use client'

import { type ReactElement } from 'react'
import { useTranslation } from '@apps/hooks'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useOperationLogs } from './hook/useOperationLogs'
import { LoggingFilterHeader } from './layout/LoggingFilterHeader'
import { LoggingTable } from './layout/LoggingTable'
import { OperationLogDetailDialog } from './layout/OperationLogDetailDialog'

export default function LoggingPage(): ReactElement {
    const {
        tab,
        setTab,
        page,
        setPage,
        totalPages,
        keyword,
        setKeyword,
        ip,
        setIp,
        startDate,
        setStartDate,
        endDate,
        setEndDate,
        list,
        isLoading,
        error,
        refresh,
        exportCsv,
        exportError,
        isExporting,
        isDetailOpen,
        detail,
        isDetailLoading,
        detailError,
        openDetail,
        closeDetail,
    } = useOperationLogs()
    const { t } = useTranslation()
    const pageMessage = error ?? exportError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>{t('logging.page.title')}</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => void refresh()}>
                        {t('common.refresh')}
                    </Button>
                    {tab !== 'login' && (
                        <Button variant="outline" disabled={isExporting} onClick={exportCsv}>
                            {isExporting ? t('logging.page.exporting') : t('logging.page.export')}
                        </Button>
                    )}
                </AppAction>
                <AppDescription>{t('logging.page.description')}</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <LoggingTable
                    tab={tab}
                    filterHeader={
                        <LoggingFilterHeader
                            tab={tab}
                            keyword={keyword}
                            onKeywordChange={setKeyword}
                            ip={ip}
                            onIpChange={setIp}
                            startDate={startDate}
                            onStartDateChange={setStartDate}
                            endDate={endDate}
                            onEndDateChange={setEndDate}
                        />
                    }
                    list={list}
                    isLoading={isLoading}
                    page={page}
                    totalPages={totalPages}
                    onPageChange={setPage}
                    onTabChange={setTab}
                    onOpenDetail={openDetail}
                />
                <OperationLogDetailDialog
                    open={isDetailOpen}
                    detail={detail}
                    isLoading={isDetailLoading}
                    error={detailError}
                    onClose={closeDetail}
                />
            </AppContent>
        </AppPage>
    )
}
