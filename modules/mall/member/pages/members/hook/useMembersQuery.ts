/**
 * 会员查询 Hook：封装会员列表筛选分页、详情与三账本流水分页读取。
 * 复用约定：数据经 memberService 获取，列表分页状态由 usePagination 管理。
 * 关键约束：筛选或切换会员时重置页码与账本类型；详情与流水查询仅在选中会员时启用。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useDebounce, usePagination } from '@apps/hooks'
import type {
    MemberDetail,
    MemberGrowthLedgerItem,
    MemberItem,
    MemberLedgerKind,
    MemberPointLedgerItem,
    MemberWalletLedgerItem,
} from '../../../../../../cloudfunctions/member/member.contracts'
import type { MemberLedgerView } from '../Members.types'
import { memberService } from '../../../services/member.service'

export interface UseMembersQueryResult {
    members: MemberItem[]
    isLoading: boolean
    error: string | null
    page: number
    setPage: (page: number) => void
    totalPages: number
    keyword: string
    setKeyword: (keyword: string) => void
    selectedMemberId: number | null
    setSelectedMemberId: (id: number | null) => void
    detail: MemberDetail | null
    isDetailLoading: boolean
    ledgerKind: MemberLedgerKind
    setLedgerKind: (kind: MemberLedgerKind) => void
    ledgerPage: number
    setLedgerPage: (page: number) => void
    ledgerTotalPages: number
    ledgerView: MemberLedgerView | null
    isLedgerLoading: boolean
}

const PAGE_SIZE = 20
const LEDGER_PAGE_SIZE = 10

export const useMembersQuery = (): UseMembersQueryResult => {
    const { page, setPage, getTotalPages, reset } = usePagination(1, PAGE_SIZE)
    const [keyword, setKeywordState] = useState('')
    const [selectedMemberId, setSelectedMemberIdState] = useState<number | null>(null)
    const [ledgerKind, setLedgerKindState] = useState<MemberLedgerKind>('growth')
    const [ledgerPage, setLedgerPage] = useState(1)
    const debouncedKeyword = useDebounce(keyword, 300).trim()

    const listQuery = useQuery({
        queryKey: ['members', 'list', page, debouncedKeyword],
        queryFn: () =>
            memberService.listMembers({
                page,
                pageSize: PAGE_SIZE,
                ...(debouncedKeyword.length > 0 ? { keyword: debouncedKeyword } : {}),
            }),
    })
    const detailQuery = useQuery({
        queryKey: ['members', 'detail', selectedMemberId],
        queryFn: () => memberService.getMember(selectedMemberId ?? 0),
        enabled: selectedMemberId !== null,
    })
    const ledgerQuery = useQuery<MemberLedgerView>({
        queryKey: ['members', 'ledger', selectedMemberId, ledgerKind, ledgerPage],
        queryFn: async (): Promise<MemberLedgerView> => {
            const input = {
                customerId: selectedMemberId ?? 0,
                ledger: ledgerKind,
                page: ledgerPage,
                pageSize: LEDGER_PAGE_SIZE,
            }
            if (ledgerKind === 'growth') {
                return { kind: 'growth', result: await memberService.listLedger<MemberGrowthLedgerItem>(input) }
            }
            if (ledgerKind === 'point') {
                return { kind: 'point', result: await memberService.listLedger<MemberPointLedgerItem>(input) }
            }
            return { kind: 'wallet', result: await memberService.listLedger<MemberWalletLedgerItem>(input) }
        },
        enabled: selectedMemberId !== null,
    })
    const firstError = listQuery.error ?? detailQuery.error ?? ledgerQuery.error
    const ledgerTotal = ledgerQuery.data?.result.total ?? 0

    return {
        members: listQuery.data?.items ?? [],
        isLoading: listQuery.isLoading,
        error: firstError instanceof Error ? firstError.message : null,
        page,
        setPage,
        totalPages: getTotalPages(listQuery.data?.total ?? 0),
        keyword,
        setKeyword: (value) => {
            setKeywordState(value)
            reset()
        },
        selectedMemberId,
        setSelectedMemberId: (id) => {
            setSelectedMemberIdState(id)
            setLedgerKindState('growth')
            setLedgerPage(1)
        },
        detail: detailQuery.data ?? null,
        isDetailLoading: selectedMemberId !== null && detailQuery.isLoading,
        ledgerKind,
        setLedgerKind: (kind) => {
            setLedgerKindState(kind)
            setLedgerPage(1)
        },
        ledgerPage,
        setLedgerPage,
        ledgerTotalPages: Math.max(1, Math.ceil(ledgerTotal / LEDGER_PAGE_SIZE)),
        ledgerView: ledgerQuery.data ?? null,
        isLedgerLoading: selectedMemberId !== null && ledgerQuery.isLoading,
    }
}
