import React, { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Building2,
  CalendarDays,
  Columns3,
  Filter,
  Kanban,
  ListTodo,
  RotateCw,
  Search,
  ShoppingCart,
  Users,
} from 'lucide-react'
import {
  useCustomerDetail,
  useSaveCareLogMutation,
  useScopedCustomersList,
} from '../../hooks/useCustomers'
import { useOrderCreatedLeads } from '../../hooks/useOrders'
import { useEmployeeFilter } from '../../hooks/useEmployeeFilter'
import { EmployeeFilter } from '../../components/common/EmployeeFilter'
import { CustomerScope } from '../../utils/customerScope'
import {
  useAssignKanbanCustomerMutation,
  useKanbanConfig,
  useRemoveKanbanAssignmentMutation,
} from '../../hooks/useKanbanConfig'
import { useCampaigns } from '../../hooks/useTelesale'
import { useDebounce } from '../../hooks/useDebounce'
import { determinePhanQuyen } from '../../services/auth.service'
import { useAuthStore } from '../../store/useAuthStore'
import { DialogState } from '../../types'
import { CustomerDto, ErpSource } from '../../types/api'
import {
  assignmentToCustomerDto,
  compareLeadCareTime,
  getKanbanAssignmentKey,
  isLeadDueTodayOrOverdue,
  isLeadOverdue,
  KanbanColumnDef,
  resolveCustomerColumnId,
  TodaySortOrder,
} from '../../types/kanbanConfig'
import dayjs from '../../lib/dayjs'
import { notify } from '../../utils/notify'
import { LeadListPanel, CARE_STATUS_OPTIONS, DATE_PRESET_OPTIONS } from './components/LeadListPanel'
import { LeadTimelinePanel, HISTORY_TYPE_OPTIONS } from './components/LeadTimelinePanel'
import { LeadDetailAndCarePanel, careOutcomes } from './components/LeadDetailAndCarePanel'
import { LeadMediaPanel } from './components/LeadMediaPanel'
import { LeadSlotBar } from './components/LeadSlotBar'
import { LeadRowNote } from './components/LeadRowNote'
import { LeadKanbanBoard, TodayLeadEntry, TodaySubFilter } from './components/LeadKanbanBoard'
import { KanbanColumnsModal } from './components/KanbanColumnsModal'

// Re-export constants để đảm bảo tương thích ngược 100%
export {
  CARE_STATUS_OPTIONS,
  DATE_PRESET_OPTIONS,
  HISTORY_TYPE_OPTIONS,
  careOutcomes,
  LeadSlotBar,
  LeadRowNote,
  LeadListPanel,
}

export interface LeadsProps {
  onOpenDialog?: (dialog: DialogState) => void
}

const INITIAL_COLUMN_PAGE_SIZE = 12
const LOAD_MORE_STEP = 15
const INITIAL_TODAY_PAGE_SIZE = 50
const TODAY_LOAD_MORE_STEP = 50

export const Leads: React.FC<LeadsProps> = ({ onOpenDialog }) => {
  const user = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const userBranchId = user?.branchId
  const isAdmin = determinePhanQuyen(user) === 'admin'

  // Bộ lọc nhân sự: admin chọn bất kỳ nhân sự nào, trưởng nhóm chỉ thấy thành viên trong nhóm
  const {
    userScope,
    canFilter: canFilterEmployees,
    options: employeeOptions,
    ctvOptions,
    selected: selectedEmployee,
    setSelected: setSelectedEmployee,
    subjectName,
    allLabel: employeeAllLabel,
    isAdmin: isAdminFilter,
    noGroupMembers,
  } = useEmployeeFilter()

  const customerScope: CustomerScope = userScope
  // Khi đang lọc theo nhân sự, thẻ ở cột tự tạo (lưu trên R2, không có thông tin chủ khách) chỉ hiện nếu khách nằm trong dữ liệu đã lọc
  const restrictAssignments = customerScope.mode !== 'all'

  // Chế độ hiển thị: Bảng Kanban (ảnh 1) | Việc hôm nay (ảnh 2)
  const [viewMode, setViewMode] = useState<'kanban' | 'today'>('kanban')
  const [todaySubFilter, setTodaySubFilter] = useState<TodaySubFilter>('all')
  const [todaySortOrder, setTodaySortOrder] = useState<TodaySortOrder>('desc')
  const [todayLimit, setTodayLimit] = useState<number>(INITIAL_TODAY_PAGE_SIZE)
  const [isManageColumnsOpen, setIsManageColumnsOpen] = useState(false)

  // Khách hàng đang chọn để xem chi tiết ở cột phải
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null)
  const [selectedCustomerSource, setSelectedCustomerSource] = useState<ErpSource>(activeErp)
  const [forcedStageId, setForcedStageId] = useState<string | null>(null)

  // Bộ lọc thanh công cụ
  const [searchQuery, setSearchQuery] = useState('')
  const debouncedSearch = useDebounce(searchQuery, 350)
  const [selectedBranchId, setSelectedBranchId] = useState<number | undefined>(undefined)
  const [selectedBranchKey, setSelectedBranchKey] = useState<string | undefined>(undefined)
  const [activeColumnFilter, setActiveColumnFilter] = useState<string>('all')

  // Số thẻ tải trên từng cột mặc định (phân trang riêng để mượt với kho 150k+ khách)
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({
    consulting: INITIAL_COLUMN_PAGE_SIZE,
    callback: INITIAL_COLUMN_PAGE_SIZE,
    scheduled: INITIAL_COLUMN_PAGE_SIZE,
    closed: INITIAL_COLUMN_PAGE_SIZE,
  })

  // Cấu hình cột Kanban & ánh xạ khách trên Cloudflare R2
  const {
    columns: kanbanColumns,
    assignments,
    refetch: refetchKanbanConfig,
  } = useKanbanConfig()
  const assignKanbanMutation = useAssignKanbanCustomerMutation()
  const removeKanbanAssignmentMutation = useRemoveKanbanAssignmentMutation()
  const saveCareLogMutation = useSaveCareLogMutation()

  // Nếu cột đang lọc bị Admin xóa -> tự động trả bộ lọc về 'all'
  useEffect(() => {
    if (
      activeColumnFilter !== 'all' &&
      !kanbanColumns.some((c) => c.id === activeColumnFilter)
    ) {
      setActiveColumnFilter('all')
    }
  }, [activeColumnFilter, kanbanColumns])

  // Danh sách chi nhánh khả dụng của hệ thống ERP hiện tại
  const { data: campaignsData } = useCampaigns()
  const availableBranches = useMemo(() => {
    const map = new Map<string, { key: string; id: number; name: string; source_erp: ErpSource }>()
    const list = campaignsData?.items || []
    list.forEach((c) => {
      if (c.branch_id && c.branch_name) {
        const erp = c.source_erp || activeErp
        const key = `${erp}_${c.branch_id}`
        map.set(key, {
          key,
          id: c.branch_id,
          name: c.branch_name,
          source_erp: erp,
        })
      }
    })
    if (userBranchId && !Array.from(map.values()).some((b) => b.id === userBranchId)) {
      map.set(`${activeErp}_${userBranchId}`, {
        key: `${activeErp}_${userBranchId}`,
        id: userBranchId,
        name: `Chi nhánh #${userBranchId}`,
        source_erp: activeErp,
      })
    }
    if (map.size === 0) {
      map.set(`${activeErp}_3`, {
        key: `${activeErp}_3`,
        id: 3,
        name: activeErp === 'zomzem' ? 'Chi nhánh Gò Vấp' : 'Chi Nhánh Đại Kim',
        source_erp: activeErp,
      })
    }
    return Array.from(map.values())
  }, [campaignsData, userBranchId, activeErp])

  const activeSlotBranch = useMemo(() => {
    if (selectedBranchKey) {
      const found = availableBranches.find((b) => b.key === selectedBranchKey)
      if (found) return found
    }
    if (selectedBranchId) {
      const found = availableBranches.find((b) => b.id === selectedBranchId)
      if (found) return found
    }
    const defaultBranch = availableBranches.find((b) => b.id === 3 && b.source_erp === activeErp)
    return defaultBranch || availableBranches[0]
  }, [selectedBranchKey, selectedBranchId, availableBranches, activeErp])

  const activeSlotBranchId = activeSlotBranch?.id || 3
  const activeSlotBranchName =
    activeSlotBranch?.name || (activeErp === 'zomzem' ? 'Chi nhánh Gò Vấp' : 'Chi Nhánh Đại Kim')
  const activeSlotBranchSource = activeSlotBranch?.source_erp || activeErp

  // Reset giới hạn tải trang Việc hôm nay khi thay đổi bộ lọc chi nhánh hoặc tìm kiếm
  useEffect(() => {
    setTodayLimit(INITIAL_TODAY_PAGE_SIZE)
  }, [selectedBranchId, debouncedSearch])

  // Nạp dữ liệu song song cho 4 cột mặc định ERP + lịch hôm nay
  const baseFilter = useMemo(
    () => ({
      customer_status: 'potential' as const,
      branch_id: selectedBranchId,
      search: debouncedSearch.trim() || undefined,
      page: 1,
    }),
    [selectedBranchId, debouncedSearch],
  )

  const consultingQuery = useScopedCustomersList({
    ...baseFilter,
    care_status: 'consulting',
    page_size: columnLimits.consulting || INITIAL_COLUMN_PAGE_SIZE,
  }, customerScope)
  const callbackQuery = useScopedCustomersList({
    ...baseFilter,
    care_status: 'callback',
    page_size: columnLimits.callback || INITIAL_COLUMN_PAGE_SIZE,
  }, customerScope)
  const scheduledQuery = useScopedCustomersList({
    ...baseFilter,
    care_status: 'scheduled',
    page_size: columnLimits.scheduled || INITIAL_COLUMN_PAGE_SIZE,
  }, customerScope)
  const todayStr = useMemo(() => dayjs().format('YYYY-MM-DD'), [])
  // API 19a không trả khách có care_status 'closed' -> cột "Đã tạo đơn" lấy khách theo customer_id của đơn hàng
  // trong tháng (cùng khoảng ngày với tab "Tất cả" của trang Đơn hàng), trừ đơn hoan_thanh
  const closedQuery = useOrderCreatedLeads({
    from_date: dayjs(todayStr).startOf('month').format('YYYY-MM-DD'),
    to_date: dayjs(todayStr).endOf('month').format('YYYY-MM-DD'),
    branch_id: selectedBranchId,
    search: debouncedSearch.trim() || undefined,
  }, customerScope)

  const todayQuery = useScopedCustomersList({
    ...baseFilter,
    next_care_date: todayStr,
    page_size: todayLimit,
  }, customerScope)
  const scopeForbidden = [consultingQuery, callbackQuery, scheduledQuery, closedQuery, todayQuery].some(
    (q) => (q.error as any)?.response?.status === 403,
  )
  const todayLoadedFromApi = todayQuery.data?.items?.length || 0
  const todayApiTotal = todayQuery.data?.total || 0
  const hasMoreToday = todayLoadedFromApi < todayApiTotal

  // Tập các khách hàng thuộc hệ thống hiện tại đang được gán vào cột Kanban tùy chỉnh trên R2
  const customColumnIds = useMemo(
    () => new Set(kanbanColumns.filter((c) => !c.isDefault).map((c) => c.id)),
    [kanbanColumns],
  )

  const activeErpCustomAssignments = useMemo(() => {
    const q = debouncedSearch.trim().toLocaleLowerCase('vi')
    return Object.values(assignments).filter((a) => {
      if (!a || a.source_erp !== activeErp) return false
      if (!customColumnIds.has(a.column_id)) return false
      if (q) {
        const hay = `${a.customer_name || ''} ${a.customer_code || ''} ${a.phone_masked || ''} ${a.district || ''} ${a.province || ''} ${a.note || ''}`.toLocaleLowerCase('vi')
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [assignments, activeErp, customColumnIds, debouncedSearch])

  // Bản đồ các customer_id đang nằm ở cột tùy chỉnh để tránh nhân đôi thẻ trong cột mặc định
  const overriddenCustomerKeys = useMemo(() => {
    const set = new Set<string>()
    Object.entries(assignments).forEach(([key, a]) => {
      if (a && a.source_erp === activeErp && customColumnIds.has(a.column_id)) {
        set.add(key)
      }
    })
    return set
  }, [assignments, activeErp, customColumnIds])

  // Gom dữ liệu khách hàng cho từng cột trên bảng Kanban
  const { columnItemsMap, columnTotalMap, columnLoadingMap } = useMemo(() => {
    const itemsMap: Record<string, CustomerDto[]> = {}
    const totalMap: Record<string, number> = {}
    const loadingMap: Record<string, boolean> = {}

    const erpQueriesByCol: Record<
      string,
      { items: CustomerDto[]; total: number; isLoading: boolean }
    > = {
      consulting: {
        items: consultingQuery.data?.items || [],
        total: consultingQuery.data?.total || 0,
        isLoading: consultingQuery.isLoading,
      },
      callback: {
        items: callbackQuery.data?.items || [],
        total: callbackQuery.data?.total || 0,
        isLoading: callbackQuery.isLoading,
      },
      scheduled: {
        items: scheduledQuery.data?.items || [],
        total: scheduledQuery.data?.total || 0,
        isLoading: scheduledQuery.isLoading,
      },
      closed: {
        items: closedQuery.data || [],
        total: closedQuery.data?.length || 0,
        isLoading: closedQuery.isLoading,
      },
    }

    // Gộp dữ liệu ERP mới nhất vào map theo customer_id để enrich thẻ trong cột tùy chỉnh nếu đã tải
    const freshLeadById = new Map<number, CustomerDto>()
    Object.entries(erpQueriesByCol).forEach(([colId, q]) => {
      // Thẻ "Đã tạo đơn" dựng từ đơn hàng, thiếu thông tin khách nên không dùng để enrich
      if (colId === 'closed') return
      q.items.forEach((lead) => freshLeadById.set(lead.customer_id, lead))
    })
    const orderCustomerIds = new Set((closedQuery.data || []).map((lead) => lead.customer_id))
    ;(todayQuery.data?.items || []).forEach((lead) => freshLeadById.set(lead.customer_id, lead))

    kanbanColumns.forEach((col) => {
      if (col.isDefault && erpQueriesByCol[col.id]) {
        const src = erpQueriesByCol[col.id]
        const filtered = src.items.filter((lead) => {
          const k = getKanbanAssignmentKey(lead.customer_id, lead.source_erp || activeErp)
          return !overriddenCustomerKeys.has(k)
        })
        // Cột "Đã tạo đơn" đã tải đủ đơn trong tháng -> chỉ cắt số thẻ hiển thị
        itemsMap[col.id] =
          col.id === 'closed'
            ? filtered.slice(0, columnLimits.closed || INITIAL_COLUMN_PAGE_SIZE)
            : filtered
        const removedCount = src.items.length - filtered.length
        totalMap[col.id] = Math.max(src.total - removedCount, filtered.length)
        loadingMap[col.id] = src.isLoading
      } else {
        // Cột tạo thêm bởi Admin: nạp từ assignments R2, enrich bằng bản mới nhất từ ERP nếu có
        const assignedLeads = activeErpCustomAssignments
          .filter((a) => a.column_id === col.id)
          .filter(
            (a) =>
              !restrictAssignments ||
              freshLeadById.has(a.customer_id) ||
              orderCustomerIds.has(a.customer_id),
          )
          .sort(
            (a, b) =>
              new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
          )
          .map((a) => {
            const fresh = freshLeadById.get(a.customer_id)
            const fallback = assignmentToCustomerDto(a)
            return fresh
              ? {
                  ...fresh,
                  note: fresh.note || fallback.note,
                  next_care_at: fresh.next_care_at || fallback.next_care_at,
                }
              : fallback
          })
        itemsMap[col.id] = assignedLeads
        totalMap[col.id] = assignedLeads.length
        loadingMap[col.id] = false
      }
    })

    return {
      columnItemsMap: itemsMap,
      columnTotalMap: totalMap,
      columnLoadingMap: loadingMap,
    }
  }, [
    kanbanColumns,
    consultingQuery.data,
    consultingQuery.isLoading,
    callbackQuery.data,
    callbackQuery.isLoading,
    scheduledQuery.data,
    scheduledQuery.isLoading,
    closedQuery.data,
    closedQuery.isLoading,
    todayQuery.data,
    overriddenCustomerKeys,
    activeErpCustomAssignments,
    activeErp,
    restrictAssignments,
    columnLimits.closed,
  ])

  // Danh sách cho chế độ "Việc hôm nay" (gom khách có lịch hôm nay + khách quá hạn từ các cột đang mở)
  const todayEntries = useMemo<TodayLeadEntry[]>(() => {
    const byId = new Map<number, CustomerDto>()
    ;(todayQuery.data?.items || []).forEach((lead) => byId.set(lead.customer_id, lead))
    Object.entries(columnItemsMap).forEach(([colId, leads]) => {
      if (colId === 'closed') return
      leads.forEach((lead) => {
        if (isLeadDueTodayOrOverdue(lead.next_care_at, lead.care_status)) {
          byId.set(lead.customer_id, lead)
        }
      })
    })

    const colById = new Map(kanbanColumns.map((c) => [c.id, c]))
    const entries: TodayLeadEntry[] = []

    byId.forEach((lead) => {
      const colId = resolveCustomerColumnId(lead, kanbanColumns, assignments, activeErp)
      if (colId === 'closed') return
      if (activeColumnFilter !== 'all' && colId !== activeColumnFilter) return
      const col = colById.get(colId) || kanbanColumns[0]
      const overdue = isLeadOverdue(lead.next_care_at, lead.care_status)
      entries.push({ lead, column: col, isOverdue: overdue })
    })

    // Sắp xếp toàn bộ theo thời gian hẹn (mặc định Mới nhất -> Cũ nhất, có nút đảo chiều)
    entries.sort((a, b) =>
      compareLeadCareTime(a.lead.next_care_at, b.lead.next_care_at, todaySortOrder),
    )

    return entries
  }, [
    todayQuery.data,
    columnItemsMap,
    kanbanColumns,
    assignments,
    activeErp,
    activeColumnFilter,
    todaySortOrder,
  ])

  // 4 Chỉ số KPI thật ở đầu trang (đúng cấu trúc 4 thẻ như ảnh mẫu)
  const kpiStats = useMemo(() => {
    const totalInFlow = Object.values(columnTotalMap).reduce((sum, n) => sum + (n || 0), 0)
    const dueTodayCount = Math.max(todayQuery.data?.total || 0, todayEntries.length)
    const overdueCount = todayEntries.filter((e) => e.isOverdue).length
    const closedCount = columnTotalMap.closed || 0
    return {
      totalInFlow,
      dueTodayCount,
      overdueCount,
      closedCount,
    }
  }, [columnTotalMap, todayQuery.data?.total, todayEntries])

  // Tự động chọn khách đầu tiên khi chưa có khách nào được chọn
  useEffect(() => {
    if (selectedCustomerId) return
    if (viewMode === 'today' && todayEntries.length > 0) {
      setSelectedCustomerId(todayEntries[0].lead.customer_id)
      setSelectedCustomerSource(todayEntries[0].lead.source_erp || activeErp)
      return
    }
    for (const col of kanbanColumns) {
      const list = columnItemsMap[col.id]
      if (list && list.length > 0) {
        setSelectedCustomerId(list[0].customer_id)
        setSelectedCustomerSource(list[0].source_erp || activeErp)
        break
      }
    }
  }, [selectedCustomerId, viewMode, todayEntries, kanbanColumns, columnItemsMap, activeErp])

  const handleSelectLead = (lead: CustomerDto) => {
    setSelectedCustomerId(lead.customer_id)
    setSelectedCustomerSource(lead.source_erp || activeErp)
  }

  const handleLoadMoreColumn = (columnId: string) => {
    setColumnLimits((prev) => ({
      ...prev,
      [columnId]: (prev[columnId] || INITIAL_COLUMN_PAGE_SIZE) + LOAD_MORE_STEP,
    }))
  }

  const handleLoadMoreToday = () => {
    setTodayLimit((prev) => prev + TODAY_LOAD_MORE_STEP)
  }

  const handleRefreshAll = () => {
    consultingQuery.refetch()
    callbackQuery.refetch()
    scheduledQuery.refetch()
    closedQuery.refetch()
    todayQuery.refetch()
    refetchKanbanConfig()
  }

  // Xử lý kéo thả (Drag & Drop) thẻ khách hàng sang cột Kanban đích
  const handleMoveCustomerToColumn = async (
    lead: CustomerDto,
    targetColumn: KanbanColumnDef,
  ) => {
    const currentColId = resolveCustomerColumnId(lead, kanbanColumns, assignments, activeErp)
    if (currentColId === targetColumn.id) return

    const leadErp = lead.source_erp || activeErp

    // Kéo sang "Đã tạo đơn" (closed): phải điền chi nhánh/slot/dịch vụ -> chọn khách và mở sẵn form chốt đơn ở cột phải
    if (targetColumn.id === 'closed') {
      handleSelectLead(lead)
      setForcedStageId('closed')
      notify('Vui lòng chọn Chi nhánh, Ca hẹn và Dịch vụ ở cột phải để hoàn tất tạo đơn.', {
        type: 'info',
      })
      return
    }

    // Kéo sang cột tùy chỉnh Admin tạo: lưu ánh xạ lên R2 (giữ nguyên trạng thái potential trên ERP)
    if (!targetColumn.isDefault) {
      try {
        await assignKanbanMutation.mutateAsync({
          customer_id: lead.customer_id,
          column_id: targetColumn.id,
          source_erp: leadErp,
          customer_code: lead.customer_code,
          customer_name: lead.customer_name,
          phone_masked: lead.phone_masked,
          district: lead.district,
          province: lead.province,
          next_care_at: lead.next_care_at,
          last_contact_at: lead.last_contact_at,
          note: lead.note,
          assigned_by: user?.name || user?.username,
        })
        notify(`Đã chuyển ${lead.customer_name} sang cột "${targetColumn.title}"`, {
          type: 'success',
        })
      } catch {
        notify('Không thể chuyển cột lúc này. Vui lòng thử lại.', { type: 'warning' })
      }
      return
    }

    // Kéo sang cột mặc định ERP ('consulting' | 'callback' | 'scheduled')
    try {
      await removeKanbanAssignmentMutation.mutateAsync({
        customerId: lead.customer_id,
        sourceErp: leadErp,
      })

      const targetErpStatus = targetColumn.erpStatus || 'consulting'
      if (lead.care_status !== targetErpStatus) {
        const validCareAt =
          lead.next_care_at && dayjs(lead.next_care_at).isValid() && !dayjs(lead.next_care_at).isBefore(dayjs().startOf('day'))
            ? lead.next_care_at
            : `${dayjs().format('YYYY-MM-DD')} 09:00:00`

        await saveCareLogMutation.mutateAsync({
          customerId: lead.customer_id,
          payload: {
            result: targetErpStatus,
            next_care_at: validCareAt,
            note: `Chuyển giai đoạn sang "${targetColumn.title}" trên bảng Kanban`,
          },
          source_erp: leadErp,
        })
      }
      notify(`Đã chuyển ${lead.customer_name} sang "${targetColumn.title}"`, { type: 'success' })
    } catch {
      notify('Không thể cập nhật giai đoạn khách hàng lên ERP.', { type: 'warning' })
    }
  }

  // Chi tiết khách hàng đang chọn để truyền tên cho Timeline
  const { data: customerDetail } = useCustomerDetail(
    selectedCustomerId || undefined,
    selectedCustomerSource,
  )

  return (
    <div className="content leads-content">
      {/* 1. Thanh hiển thị Slot chiến dịch thu gọn ở trên cùng */}
      <LeadSlotBar
        branchId={activeSlotBranchId}
        branchName={activeSlotBranchName}
        availableBranches={availableBranches}
        selectedBranchKey={activeSlotBranch?.key}
        onBranchChange={(newBranchId, _source, newKey) => {
          setSelectedBranchId(newBranchId)
          if (newKey) setSelectedBranchKey(newKey)
        }}
        source_erp={activeSlotBranchSource}
      />

      {/* 2. Cụm 4 Thẻ chỉ số KPI theo bố cục trang mẫu (giữ màu chuẩn hệ thống src) */}
      <section className="call-stat-grid" style={{ marginBottom: '14px' }}>
        <article
          className="call-stat blue"
          onClick={() => {
            setViewMode('kanban')
            setActiveColumnFilter('all')
          }}
          style={{
            cursor: 'pointer',
            border:
              viewMode === 'kanban' && activeColumnFilter !== 'closed'
                ? '1.5px solid #2575df'
                : undefined,
            background:
              viewMode === 'kanban' && activeColumnFilter !== 'closed' ? '#f4f9ff' : undefined,
          }}
        >
          <div className="card-icon">
            <Users size={21} />
          </div>
          <div>
            <p>Tổng khách trong luồng</p>
            <strong>{kpiStats.totalInFlow.toLocaleString('vi-VN')}</strong>
          </div>
        </article>

        <article
          className="call-stat green"
          onClick={() => {
            setViewMode('today')
            setTodaySubFilter('all')
          }}
          style={{
            cursor: 'pointer',
            border:
              viewMode === 'today' && todaySubFilter !== 'overdue'
                ? '1.5px solid #0bad79'
                : undefined,
            background:
              viewMode === 'today' && todaySubFilter !== 'overdue' ? '#f1fcf7' : undefined,
          }}
        >
          <div className="card-icon">
            <CalendarDays size={21} />
          </div>
          <div>
            <p>Cần xử lý hôm nay</p>
            <strong>{kpiStats.dueTodayCount.toLocaleString('vi-VN')}</strong>
          </div>
        </article>

        <article
          className="call-stat"
          onClick={() => {
            setViewMode('today')
            setTodaySubFilter('overdue')
          }}
          style={{
            cursor: 'pointer',
            border:
              viewMode === 'today' && todaySubFilter === 'overdue'
                ? '1.5px solid #e11d48'
                : undefined,
            background:
              viewMode === 'today' && todaySubFilter === 'overdue' ? '#fff5f6' : undefined,
          }}
        >
          <div
            className="card-icon"
            style={{ background: '#fff1f2', color: '#e11d48' }}
          >
            <AlertTriangle size={21} />
          </div>
          <div>
            <p>Đã quá hạn</p>
            <strong style={{ color: kpiStats.overdueCount > 0 ? '#e11d48' : undefined }}>
              {kpiStats.overdueCount.toLocaleString('vi-VN')}
            </strong>
          </div>
        </article>

        <article
          className="call-stat blue"
          onClick={() => {
            setViewMode('kanban')
            setActiveColumnFilter((prev) => (prev === 'closed' ? 'all' : 'closed'))
          }}
          style={{
            cursor: 'pointer',
            border:
              viewMode === 'kanban' && activeColumnFilter === 'closed'
                ? '1.5px solid #2575df'
                : undefined,
            background:
              viewMode === 'kanban' && activeColumnFilter === 'closed' ? '#f4f9ff' : undefined,
          }}
        >
          <div className="card-icon">
            <ShoppingCart size={21} />
          </div>
          <div>
            <p>Đã tạo đơn</p>
            <strong>{kpiStats.closedCount.toLocaleString('vi-VN')}</strong>
          </div>
        </article>
      </section>

      {/* 3. Bố cục chính 2 cột: Trái (Toolbar + Kanban / Việc hôm nay) | Phải (Sticky Hồ sơ + Báo cáo + Lịch sử) */}
      <div className="leads-grid leads-kanban-grid">
        {/* CỘT TRÁI: Thanh công cụ & Bảng Kanban / Việc hôm nay */}
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Thanh Toolbar chuyển chế độ xem + Bộ lọc + Nút Admin quản lý cột (đồng bộ chiều cao 36px) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              background: '#ffffff',
              border: '1px solid #e2eaf4',
              borderRadius: '10px',
              padding: '9px 12px',
            }}
          >
            {/* Trái: Chuyển chế độ Bảng Kanban | Việc hôm nay + Quản lý cột (Admin) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: '36px',
                  boxSizing: 'border-box',
                  background: '#f1f5f9',
                  padding: '3px',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                }}
              >
                <button
                  type="button"
                  onClick={() => setViewMode('kanban')}
                  style={{
                    height: '28px',
                    padding: '0 12px',
                    borderRadius: '6px',
                    border: 'none',
                    background: viewMode === 'kanban' ? '#2575df' : 'transparent',
                    color: viewMode === 'kanban' ? '#ffffff' : '#475569',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Kanban size={14} />
                  <span>Bảng Kanban</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('today')}
                  style={{
                    height: '28px',
                    padding: '0 12px',
                    borderRadius: '6px',
                    border: 'none',
                    background: viewMode === 'today' ? '#2575df' : 'transparent',
                    color: viewMode === 'today' ? '#ffffff' : '#475569',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <ListTodo size={14} />
                  <span>Việc hôm nay</span>
                  {kpiStats.dueTodayCount > 0 && (
                    <span
                      style={{
                        fontSize: '10px',
                        padding: '1px 6px',
                        borderRadius: '10px',
                        background: viewMode === 'today' ? 'rgba(255,255,255,0.22)' : '#e2e8f0',
                        color: viewMode === 'today' ? '#ffffff' : '#334155',
                        fontWeight: 700,
                      }}
                    >
                      {kpiStats.dueTodayCount.toLocaleString('vi-VN')}
                    </span>
                  )}
                </button>
              </div>

              {/* Chỉ Admin có quyền tạo / sửa / xóa cột Kanban */}
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setIsManageColumnsOpen(true)}
                  title="Tạo thêm, chỉnh sửa hoặc sắp xếp các cột Kanban (Chỉ Admin)"
                  style={{
                    height: '36px',
                    boxSizing: 'border-box',
                    padding: '0 12px',
                    borderRadius: '8px',
                    border: '1px solid #bfdbfe',
                    background: '#eff6ff',
                    color: '#1d4ed8',
                    fontSize: '11.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Columns3 size={14} />
                  <span>Quản lý cột</span>
                </button>
              )}

              {/* Lọc theo nhân sự: admin chọn nhân viên kinh doanh, trưởng nhóm chỉ thấy thành viên trong nhóm */}
              {canFilterEmployees && (
                <EmployeeFilter
                  className="dbf-lg"
                  value={selectedEmployee}
                  onChange={setSelectedEmployee}
                  allLabel={employeeAllLabel}
                  selfLabel="Của tôi"
                  options={employeeOptions}
                  ctvOptions={ctvOptions}
                  allTabLabel={isAdminFilter ? undefined : 'Thành viên nhóm'}
                  currentLabel={subjectName}
                  disableAll={noGroupMembers}
                  emptyHint={
                    isAdminFilter
                      ? 'Chưa tải được danh sách nhân sự.'
                      : 'Bạn chưa có thành viên nào trong nhóm. Admin xếp nhóm ở mục Quản lý nhân viên.'
                  }
                />
              )}
            </div>

            {scopeForbidden && (
              <div className="dbf-error" role="alert" style={{ flex: '1 1 100%', margin: 0 }}>
                <AlertTriangle size={14} /> ERP không cho phép bạn xem khách của nhân sự này (ngoài phạm vi được cấp
                quyền). Hãy chọn nhân sự khác hoặc nhờ admin điều chỉnh quyền trên ERP.
              </div>
            )}

            {/* Phải: Tìm kiếm + Lọc chi nhánh + Lọc theo Cột Kanban / Kết quả + Refresh */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 auto', justifyContent: 'flex-end' }}>
              {/* Ô tìm kiếm */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  height: '36px',
                  boxSizing: 'border-box',
                  padding: '0 10px',
                  borderRadius: '8px',
                  border: '1px solid #dce6f2',
                  background: '#ffffff',
                  minWidth: '185px',
                  maxWidth: '250px',
                  flex: '1 1 185px',
                }}
              >
                <Search size={14} color="#2575df" style={{ flexShrink: 0 }} />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên khách, SĐT, khu vực..."
                  style={{
                    border: 'none',
                    outline: 'none',
                    width: '100%',
                    fontSize: '11.5px',
                    color: '#334155',
                    background: 'transparent',
                  }}
                />
              </div>

              {/* Bộ lọc Chi nhánh */}
              <div style={{ display: 'inline-flex', alignItems: 'center', position: 'relative' }}>
                <Building2
                  size={13}
                  color="#2575df"
                  style={{ position: 'absolute', left: '10px', pointerEvents: 'none' }}
                />
                <select
                  value={selectedBranchId ? String(selectedBranchId) : ''}
                  onChange={(e) => {
                    const v = e.target.value ? Number(e.target.value) : undefined
                    setSelectedBranchId(v)
                    const found = availableBranches.find((b) => b.id === v)
                    setSelectedBranchKey(found?.key)
                  }}
                  style={{
                    height: '36px',
                    boxSizing: 'border-box',
                    padding: '0 10px 0 28px',
                    borderRadius: '8px',
                    border: '1px solid #dce6f2',
                    background: selectedBranchId ? '#eff6ff' : '#ffffff',
                    color: selectedBranchId ? '#1d4ed8' : '#475569',
                    fontSize: '11.5px',
                    fontWeight: selectedBranchId ? 600 : 500,
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="">Tất cả chi nhánh</option>
                  {availableBranches.map((b) => (
                    <option key={b.key} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Bộ lọc theo Cột Kanban / Kết quả cuộc gọi */}
              <div style={{ display: 'inline-flex', alignItems: 'center', position: 'relative' }}>
                <Filter
                  size={13}
                  color="#2575df"
                  style={{ position: 'absolute', left: '10px', pointerEvents: 'none' }}
                />
                <select
                  value={activeColumnFilter}
                  onChange={(e) => setActiveColumnFilter(e.target.value)}
                  style={{
                    height: '36px',
                    boxSizing: 'border-box',
                    padding: '0 10px 0 28px',
                    borderRadius: '8px',
                    border: '1px solid #dce6f2',
                    background: activeColumnFilter !== 'all' ? '#eff6ff' : '#ffffff',
                    color: activeColumnFilter !== 'all' ? '#1d4ed8' : '#475569',
                    fontSize: '11.5px',
                    fontWeight: activeColumnFilter !== 'all' ? 600 : 500,
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="all">Tất cả giai đoạn ({kanbanColumns.length})</option>
                  {kanbanColumns.map((col) => (
                    <option key={col.id} value={col.id}>
                      {col.title}
                    </option>
                  ))}
                </select>
              </div>

              {/* Nút làm mới */}
              <button
                type="button"
                onClick={handleRefreshAll}
                title="Làm mới dữ liệu Kanban"
                style={{
                  width: '36px',
                  height: '36px',
                  boxSizing: 'border-box',
                  borderRadius: '8px',
                  border: '1px solid #dce6f2',
                  background: '#ffffff',
                  color: '#475569',
                  display: 'grid',
                  placeItems: 'center',
                  cursor: 'pointer',
                }}
              >
                <RotateCw size={14} />
              </button>
            </div>
          </div>

          {/* Bảng Kanban / Danh sách Việc hôm nay */}
          <LeadKanbanBoard
            viewMode={viewMode}
            columns={kanbanColumns}
            activeColumnFilter={activeColumnFilter}
            columnItemsMap={columnItemsMap}
            columnTotalMap={columnTotalMap}
            columnLoadingMap={columnLoadingMap}
            onLoadMoreColumn={handleLoadMoreColumn}
            todayItems={todayEntries}
            todayTotal={todayApiTotal}
            hasMoreToday={hasMoreToday}
            isLoadingToday={todayQuery.isLoading}
            isLoadingMoreToday={todayQuery.isFetching && todayLoadedFromApi > 0}
            onLoadMoreToday={handleLoadMoreToday}
            todaySubFilter={todaySubFilter}
            onTodaySubFilterChange={setTodaySubFilter}
            todaySortOrder={todaySortOrder}
            onTodaySortOrderChange={setTodaySortOrder}
            selectedCustomerId={selectedCustomerId}
            onSelectCustomer={handleSelectLead}
            onMoveCustomerToColumn={handleMoveCustomerToColumn}
          />
        </div>

        {/* CỘT PHẢI: Sticky Hồ sơ khách hàng, Báo cáo sau cuộc gọi, Lịch sử chăm sóc & Media */}
        <aside className="lead-detail-column leads-kanban-aside">
          <LeadDetailAndCarePanel
            customerId={selectedCustomerId}
            onOpenDialog={onOpenDialog}
            source_erp={selectedCustomerSource}
            forcedStageId={forcedStageId}
            onClearForcedStage={() => setForcedStageId(null)}
          />
          <LeadTimelinePanel
            customerId={selectedCustomerId}
            customerName={customerDetail?.customer_name}
            source_erp={selectedCustomerSource}
          />
          <LeadMediaPanel
            customerId={selectedCustomerId}
            source_erp={selectedCustomerSource}
          />
        </aside>
      </div>

      {/* Modal quản lý cột Kanban dành riêng cho Admin */}
      {isAdmin && (
        <KanbanColumnsModal
          isOpen={isManageColumnsOpen}
          onClose={() => setIsManageColumnsOpen(false)}
        />
      )}
    </div>
  )
}

export default Leads
