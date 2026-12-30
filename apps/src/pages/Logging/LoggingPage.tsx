/**
 * 日志审计控制台页面：按操作、错误、安全与登录四类查看脱敏日志，支持筛选、详情 Diff 与 CSV 导出。
 * 复用约定：数据与操作由 useOperationLogs 统一提供，展示结构由 layout/ 子组件承载。
 * 关键约束：仅展示后端白名单 DTO；页面级错误合并为单一 pageMessage 由 AppMessage 承载；导出受服务端鉴权与限流约束。
 */
'use client'

import { type ReactElement } from 'react'
import { AppAction, AppContent, AppDescription, AppHeader, AppMessage, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Card, CardContent } from '@components/ui/card'
import { Button } from '@packages/components/Button'
import { useOperationLogs } from './hook/useOperationLogs'
import { LoggingFilterHeader } from './layout/LoggingFilterHeader'
import { LoggingPagination } from './layout/LoggingPagination'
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
        total,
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
    const pageMessage = error ?? exportError

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>日志审计</AppTitle>
                <AppAction>
                    <Button variant="outline" onClick={() => void refresh()}>
                        刷新
                    </Button>
                    {tab !== 'login' && (
                        <Button variant="outline" disabled={isExporting} onClick={exportCsv}>
                            {isExporting ? '导出中…' : '导出 CSV'}
                        </Button>
                    )}
                </AppAction>
                <AppDescription>查看系统操作、异常、安全事件与登录记录，变更 Diff 已脱敏</AppDescription>
                {pageMessage !== null && <AppMessage title={pageMessage} variant="destructive" />}
            </AppHeader>
            <AppContent>
                <Card>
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
                    <CardContent className="space-y-4">
                        <LoggingTable
                            tab={tab}
                            list={list}
                            isLoading={isLoading}
                            onTabChange={setTab}
                            onOpenDetail={openDetail}
                        />
                        <LoggingPagination page={page} total={total} totalPages={totalPages} onPageChange={setPage} />
                    </CardContent>
                </Card>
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
