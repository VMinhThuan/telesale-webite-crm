import React, { useMemo, useState } from 'react'
import { ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarClock, ChevronDown, Loader2 } from 'lucide-react'
import dayjs from '../../../lib/dayjs'
import { useCustomerHistory } from '../../../hooks/useCustomers'
import { CustomerDto, ErpSource } from '../../../types/api'
import {
  compareLeadCareTime,
  isLeadOverdue,
  KanbanColumnDef,
  TodaySortOrder,
} from '../../../types/kanbanConfig'

interface LeadCardNotePreviewProps {
  customerId: number
  sourceErp?: ErpSource
  fallbackNote?: string
  singleLine?: boolean
}

/**
 * Hiển thị nhanh ghi chú tương tác mới nhất trên thẻ Kanban / hàng Việc hôm nay
 * (Tái sử dụng cache React Query từ useCustomerHistory, ưu tiên fallbackNote nếu có sẵn)
 */
const LeadCardNotePreview: React.FC<LeadCardNotePreviewProps> = ({
  customerId,
  sourceErp,
  fallbackNote,
  singleLine = false,
}) => {
  const hasFallback = Boolean(fallbackNote && fallbackNote.trim().length > 0)
  const { data: history } = useCustomerHistory(hasFallback ? undefined : customerId, undefined, sourceErp)

  const displayNote = useMemo(() => {
    if (hasFallback) return fallbackNote!.trim()
    if (!history || history.length === 0) return ''
    const withNote = history.find((h) => h.note && h.note.trim().length > 0)
    if (withNote?.note) return withNote.note.trim()
    const withResult = history.find((h) => h.result && h.result.trim().length > 0)
    return withResult?.result?.trim() || ''
  }, [hasFallback, fallbackNote, history])

  if (!displayNote) {
    return (
      <span style={{ color: '#94a3b8', fontSize: '11px', fontStyle: 'italic' }}>
        Chưa có ghi chú chăm sóc
      </span>
    )
  }

  return (
    <span
      title={displayNote}
      style={{
        display: '-webkit-box',
        WebkitLineClamp: singleLine ? 1 : 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'normal',
        wordBreak: 'break-word',
        color: '#475569',
        fontSize: '11.5px',
        lineHeight: 1.4,
      }}
    >
      {displayNote}
    </span>
  )
}

function formatShortCareTime(nextCareAt?: string | null): string {
  if (!nextCareAt) return 'Chưa có lịch hẹn'
  const parsed = dayjs(nextCareAt)
  if (!parsed.isValid() || parsed.year() < 2000 || parsed.year() > 2100) {
    return 'Chưa có lịch hẹn'
  }
  const dateFormat = parsed.year() !== dayjs().year() ? 'DD/MM/YYYY' : 'DD/MM'
  return `${parsed.format('HH:mm')} · ${parsed.format(dateFormat)}`
}

function formatLocation(lead: CustomerDto): string {
  const parts = [lead.district, lead.province].filter((p) => p && p.trim().length > 0)
  if (parts.length > 0) return parts.join(', ')
  return lead.phone_masked || 'Chưa rõ khu vực'
}

export interface TodayLeadEntry {
  lead: CustomerDto
  column: KanbanColumnDef
  isOverdue: boolean
}

export type TodaySubFilter = 'all' | 'due_today' | 'overdue'
export type { TodaySortOrder }

export interface LeadKanbanBoardProps {
  viewMode: 'kanban' | 'today'
  columns: KanbanColumnDef[]
  activeColumnFilter: string
  columnItemsMap: Record<string, CustomerDto[]>
  columnTotalMap: Record<string, number>
  columnLoadingMap: Record<string, boolean>
  onLoadMoreColumn: (columnId: string) => void
  todayItems: TodayLeadEntry[]
  todayTotal?: number
  hasMoreToday?: boolean
  isLoadingToday?: boolean
  isLoadingMoreToday?: boolean
  onLoadMoreToday?: () => void
  todaySubFilter?: TodaySubFilter
  onTodaySubFilterChange?: (filter: TodaySubFilter) => void
  todaySortOrder?: TodaySortOrder
  onTodaySortOrderChange?: (order: TodaySortOrder) => void
  selectedCustomerId: number | null
  onSelectCustomer: (lead: CustomerDto) => void
  onMoveCustomerToColumn: (lead: CustomerDto, targetColumn: KanbanColumnDef) => void
}

const TODAY_GRID_TEMPLATE =
  'minmax(112px, 134px) minmax(145px, 185px) minmax(140px, 195px) minmax(200px, 1fr) minmax(168px, auto)'

export const LeadKanbanBoard: React.FC<LeadKanbanBoardProps> = ({
  viewMode,
  columns,
  activeColumnFilter,
  columnItemsMap,
  columnTotalMap,
  columnLoadingMap,
  onLoadMoreColumn,
  todayItems,
  todayTotal,
  hasMoreToday = false,
  isLoadingToday = false,
  isLoadingMoreToday = false,
  onLoadMoreToday,
  todaySubFilter,
  onTodaySubFilterChange,
  todaySortOrder,
  onTodaySortOrderChange,
  selectedCustomerId,
  onSelectCustomer,
  onMoveCustomerToColumn,
}) => {
  const [draggingLead, setDraggingLead] = useState<CustomerDto | null>(null)
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null)
  const [internalTodayFilter, setInternalTodayFilter] = useState<TodaySubFilter>('all')
  const [internalSortOrder, setInternalSortOrder] = useState<TodaySortOrder>('desc')

  const activeTodayFilter = todaySubFilter ?? internalTodayFilter
  const activeSortOrder = todaySortOrder ?? internalSortOrder

  const handleChangeTodayFilter = (next: TodaySubFilter) => {
    if (onTodaySubFilterChange) {
      onTodaySubFilterChange(next)
    } else {
      setInternalTodayFilter(next)
    }
  }

  const handleToggleSortOrder = () => {
    const next: TodaySortOrder = activeSortOrder === 'desc' ? 'asc' : 'desc'
    if (onTodaySortOrderChange) {
      onTodaySortOrderChange(next)
    } else {
      setInternalSortOrder(next)
    }
  }

  const visibleColumns = useMemo(() => {
    if (activeColumnFilter === 'all') return columns
    return columns.filter((c) => c.id === activeColumnFilter)
  }, [columns, activeColumnFilter])

  const { overdueTodayCount, onTimeTodayCount, filteredTodayItems } = useMemo(() => {
    let overdueCount = 0
    let onTimeCount = 0
    todayItems.forEach((entry) => {
      if (entry.isOverdue) overdueCount += 1
      else onTimeCount += 1
    })
    const filtered =
      activeTodayFilter === 'overdue'
        ? todayItems.filter((e) => e.isOverdue)
        : activeTodayFilter === 'due_today'
          ? todayItems.filter((e) => !e.isOverdue)
          : todayItems
    const sorted = [...filtered].sort((a, b) =>
      compareLeadCareTime(a.lead.next_care_at, b.lead.next_care_at, activeSortOrder),
    )
    return {
      overdueTodayCount: overdueCount,
      onTimeTodayCount: onTimeCount,
      filteredTodayItems: sorted,
    }
  }, [todayItems, activeTodayFilter, activeSortOrder])

  // CHẾ ĐỘ 2: VIỆC HÔM NAY (Bố cục danh sách hàng ngang gọn giống ảnh mẫu 2)
  if (viewMode === 'today') {
    if (isLoadingToday && todayItems.length === 0) {
      return (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e4ecf7',
            borderRadius: '10px',
            padding: '48px 20px',
            textAlign: 'center',
            color: '#64748b',
            fontSize: '12.5px',
          }}
        >
          <Loader2
            size={22}
            style={{ animation: 'spin 1s linear infinite', margin: '0 auto 10px', color: '#2575df' }}
          />
          Đang tải danh sách việc cần xử lý hôm nay...
        </div>
      )
    }

    if (todayItems.length === 0) {
      return (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e4ecf7',
            borderRadius: '10px',
            padding: '48px 20px',
            textAlign: 'center',
            color: '#64748b',
          }}
        >
          <CalendarClock size={30} style={{ color: '#94a3b8', margin: '0 auto 10px' }} />
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#1a335f', marginBottom: '4px' }}>
            Không có khách cần xử lý hôm nay
          </div>
          <p style={{ margin: 0, fontSize: '12px', color: '#64748b' }}>
            Toàn bộ lịch chăm sóc đến hạn hôm nay đã được xử lý hoặc chưa có khách nào khớp bộ lọc.
          </p>
        </div>
      )
    }

    const filterButtons: { key: TodaySubFilter; label: string; count: number; danger?: boolean }[] = [
      { key: 'all', label: 'Tất cả', count: todayItems.length },
      { key: 'due_today', label: 'Đúng hôm nay', count: onTimeTodayCount },
      { key: 'overdue', label: 'Quá hạn', count: overdueTodayCount, danger: true },
    ]

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {/* Thanh lọc nhanh Đúng hôm nay / Quá hạn + bộ đếm */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            flexWrap: 'wrap',
            padding: '2px 2px 4px',
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            {filterButtons.map((btn) => {
              const isActive = activeTodayFilter === btn.key
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => handleChangeTodayFilter(btn.key)}
                  style={{
                    height: '28px',
                    padding: '0 10px',
                    borderRadius: '999px',
                    border: isActive
                      ? `1px solid ${btn.danger ? '#e11d48' : '#2575df'}`
                      : '1px solid #dbe5f2',
                    background: isActive
                      ? btn.danger
                        ? '#fff1f2'
                        : '#eff6ff'
                      : '#ffffff',
                    color: isActive
                      ? btn.danger
                        ? '#be123c'
                        : '#1d4ed8'
                      : '#475569',
                    fontSize: '11px',
                    fontWeight: isActive ? 700 : 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span>{btn.label}</span>
                  <span
                    style={{
                      fontSize: '10px',
                      fontWeight: 700,
                      padding: '0 5px',
                      borderRadius: '999px',
                      background: isActive
                        ? btn.danger
                          ? '#fecdd3'
                          : '#dbeafe'
                        : '#f1f5f9',
                      color: isActive
                        ? btn.danger
                          ? '#9f1239'
                          : '#1d4ed8'
                        : '#64748b',
                    }}
                  >
                    {btn.count}
                  </span>
                </button>
              )
            })}
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleToggleSortOrder}
              title={
                activeSortOrder === 'desc'
                  ? 'Đang xếp lịch hẹn mới nhất lên đầu — Bấm để đổi sang cũ nhất trước'
                  : 'Đang xếp lịch hẹn cũ nhất lên đầu — Bấm để đổi sang mới nhất trước'
              }
              style={{
                height: '28px',
                padding: '0 10px',
                borderRadius: '999px',
                border: '1px solid #dbe5f2',
                background: '#ffffff',
                color: '#1e3a5f',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
              }}
            >
              {activeSortOrder === 'desc' ? (
                <ArrowDownWideNarrow size={13} color="#2575df" />
              ) : (
                <ArrowUpNarrowWide size={13} color="#2575df" />
              )}
              <span>{activeSortOrder === 'desc' ? 'Mới nhất trước' : 'Cũ nhất trước'}</span>
            </button>

            <span style={{ fontSize: '11px', color: '#64748b' }}>
              Hiển thị <b>{filteredTodayItems.length}</b>
              {todayTotal && todayTotal > todayItems.length
                ? ` / ${todayTotal.toLocaleString('vi-VN')} lịch hẹn`
                : ' khách'}
            </span>
          </div>
        </div>

        {/* Khung danh sách có thanh tiêu đề cột mỏng */}
        <div style={{ overflowX: 'auto', paddingBottom: '4px' }}>
          <div style={{ minWidth: '790px', display: 'flex', flexDirection: 'column', gap: '7px' }}>
            {/* Header cột mỏng */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: TODAY_GRID_TEMPLATE,
                alignItems: 'center',
                gap: '12px',
                padding: '6px 14px',
                borderRadius: '8px',
                background: '#f4f7fc',
                border: '1px solid #e6eef8',
                fontSize: '10.5px',
                fontWeight: 700,
                color: '#64748b',
                textTransform: 'uppercase',
                letterSpacing: '0.3px',
              }}
            >
              <span>Giai đoạn</span>
              <span>Khách hàng</span>
              <span>Khu vực</span>
              <span>Ghi chú gần nhất</span>
              <span style={{ textAlign: 'right' }}>Lịch hẹn / Mã KH</span>
            </div>

            {filteredTodayItems.length === 0 ? (
              <div
                style={{
                  background: '#ffffff',
                  border: '1px dashed #d8e3f0',
                  borderRadius: '10px',
                  padding: '32px 16px',
                  textAlign: 'center',
                  color: '#64748b',
                  fontSize: '12px',
                }}
              >
                Không có khách hàng nào trong mục lọc này.
              </div>
            ) : (
              filteredTodayItems.map(({ lead, column, isOverdue }) => {
                const isSelected = selectedCustomerId === lead.customer_id
                const timeLabel = formatShortCareTime(lead.next_care_at)
                return (
                  <div
                    key={`${lead.source_erp || 'erp'}_${lead.customer_id}`}
                    className="today-lead-row"
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectCustomer(lead)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectCustomer(lead)
                      }
                    }}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: TODAY_GRID_TEMPLATE,
                      alignItems: 'center',
                      gap: '12px',
                      padding: '11px 14px',
                      borderRadius: '10px',
                      background: isSelected ? '#eef6ff' : '#ffffff',
                      border: isSelected ? '1.5px solid #2575df' : '1px solid #e2eaf4',
                      boxShadow: isSelected
                        ? '0 4px 12px rgba(37, 117, 223, 0.12)'
                        : '0 1px 2px rgba(15, 23, 42, 0.03)',
                      cursor: 'pointer',
                    }}
                  >
                    {/* 1. Tag giai đoạn */}
                    <div style={{ minWidth: 0 }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '10.5px',
                          fontWeight: 600,
                          background: '#f1f5f9',
                          color: '#334155',
                          borderLeft: `3px solid ${column.color}`,
                          maxWidth: '100%',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={column.title}
                      >
                        {column.title}
                      </span>
                    </div>

                    {/* 2. Tên khách & SĐT */}
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: '#1a335f',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                        title={lead.customer_name}
                      >
                        {lead.customer_name}
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#8091aa', marginTop: '1px' }}>
                        {lead.phone_masked}
                      </div>
                    </div>

                    {/* 3. Khu vực */}
                    <div
                      style={{
                        fontSize: '11.5px',
                        color: '#64748b',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={formatLocation(lead)}
                    >
                      {formatLocation(lead)}
                    </div>

                    {/* 4. Ghi chú / Việc tiếp theo */}
                    <div style={{ minWidth: 0 }}>
                      <LeadCardNotePreview
                        customerId={lead.customer_id}
                        sourceErp={lead.source_erp}
                        fallbackNote={lead.note}
                        singleLine
                      />
                    </div>

                    {/* 5. Thời gian hẹn (đỏ nếu quá hạn) + Mã KH */}
                    <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div
                        style={{
                          fontSize: '11px',
                          fontWeight: isOverdue ? 700 : 600,
                          color: isOverdue ? '#e11d48' : '#475569',
                        }}
                      >
                        {isOverdue ? `Quá hạn · ${timeLabel}` : timeLabel}
                      </div>
                      <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>
                        {lead.customer_code}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>

        {/* Nút Tải thêm khi server còn lịch hẹn hôm nay */}
        {hasMoreToday && onLoadMoreToday && (
          <button
            type="button"
            onClick={onLoadMoreToday}
            disabled={isLoadingMoreToday}
            style={{
              width: '100%',
              height: '36px',
              marginTop: '2px',
              borderRadius: '8px',
              border: '1px dashed #c4d5ec',
              background: '#ffffff',
              color: '#2575df',
              fontSize: '11.5px',
              fontWeight: 600,
              cursor: isLoadingMoreToday ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
            }}
          >
            {isLoadingMoreToday ? (
              <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} />
            ) : (
              <ChevronDown size={14} />
            )}
            <span>
              Tải thêm việc hôm nay
              {todayTotal ? ` (${todayItems.length}/${todayTotal.toLocaleString('vi-VN')})` : ''}
            </span>
          </button>
        )}
      </div>
    )
  }

  // CHẾ ĐỘ 1: BẢNG KANBAN (Bố cục cột ngang tràn đều 100% chiều rộng, cuộn dọc độc lập từng cột)
  return (
    <div
      className="kanban-board-track"
      style={{
        display: 'flex',
        gap: '12px',
        overflowX: 'auto',
        paddingBottom: '8px',
        alignItems: 'stretch',
      }}
    >
      {visibleColumns.map((col) => {
        const items = columnItemsMap[col.id] || []
        const total = columnTotalMap[col.id] ?? items.length
        const isLoading = Boolean(columnLoadingMap[col.id])
        const isDragOver = dragOverColumnId === col.id
        const hasMore = Boolean(col.isDefault) && items.length < total

        return (
          <div
            key={col.id}
            className="kanban-column"
            onDragOver={(e) => {
              e.preventDefault()
              if (dragOverColumnId !== col.id) {
                setDragOverColumnId(col.id)
              }
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDragOverColumnId(null)
              }
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragOverColumnId(null)
              if (draggingLead) {
                onMoveCustomerToColumn(draggingLead, col)
                setDraggingLead(null)
              }
            }}
            style={{
              flex: visibleColumns.length === 1 ? '1 1 100%' : '1 1 255px',
              minWidth: visibleColumns.length === 1 ? '320px' : '240px',
              maxWidth: visibleColumns.length === 1 ? '580px' : undefined,
              background: isDragOver ? '#eaf3ff' : '#f4f7fc',
              borderRadius: '10px',
              border: isDragOver ? `1.5px dashed ${col.color}` : '1px solid #e2eaf4',
              borderTop: `3px solid ${col.color}`,
              padding: '10px',
              display: 'flex',
              flexDirection: 'column',
              gap: '9px',
              transition: 'background 0.15s ease, border-color 0.15s ease',
            }}
          >
            {/* Header cột Kanban (cố định trên đầu cột) */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '6px',
                padding: '2px 2px 4px',
                flexShrink: 0,
              }}
            >
              <strong
                style={{
                  fontSize: '12.5px',
                  fontWeight: 700,
                  color: '#1a335f',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={col.title}
              >
                {col.title}
              </strong>
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 700,
                  color: '#29426d',
                  background: '#e5eef9',
                  padding: '2px 8px',
                  borderRadius: '12px',
                  flexShrink: 0,
                }}
              >
                {total.toLocaleString('vi-VN')}
              </span>
            </div>

            {/* Danh sách thẻ cuộn dọc độc lập bên trong từng cột */}
            <div
              className="kanban-column-body"
              style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
            >
              {isLoading && items.length === 0 ? (
                <div
                  style={{
                    padding: '24px 10px',
                    textAlign: 'center',
                    color: '#94a3b8',
                    fontSize: '11.5px',
                    background: '#ffffff',
                    borderRadius: '8px',
                    border: '1px dashed #dce6f2',
                  }}
                >
                  <Loader2
                    size={16}
                    style={{ animation: 'spin 1s linear infinite', margin: '0 auto 6px', color: '#2575df' }}
                  />
                  Đang tải...
                </div>
              ) : items.length === 0 ? (
                <div
                  style={{
                    padding: '28px 12px',
                    textAlign: 'center',
                    color: '#94a3b8',
                    fontSize: '11.5px',
                    background: 'rgba(255,255,255,0.68)',
                    borderRadius: '8px',
                    border: '1px dashed #d8e3f0',
                  }}
                >
                  Chưa có khách trong cột này
                </div>
              ) : (
                items.map((lead) => {
                  const isSelected = selectedCustomerId === lead.customer_id
                  const overdue = isLeadOverdue(lead.next_care_at, col.id === 'closed' ? 'closed' : lead.care_status)
                  const timeLabel = formatShortCareTime(lead.next_care_at)

                  return (
                    <div
                      key={`${lead.source_erp || 'erp'}_${lead.customer_id}`}
                      className="kanban-card-item"
                      draggable
                      onDragStart={() => setDraggingLead(lead)}
                      onDragEnd={() => {
                        setDraggingLead(null)
                        setDragOverColumnId(null)
                      }}
                      onClick={() => onSelectCustomer(lead)}
                      style={{
                        background: isSelected ? '#eef6ff' : '#ffffff',
                        border: isSelected ? '1.5px solid #2575df' : '1px solid #e2eaf4',
                        borderRadius: '9px',
                        padding: '10px 11px',
                        cursor: 'pointer',
                        boxShadow: isSelected
                          ? '0 4px 12px rgba(37, 117, 223, 0.14)'
                          : '0 1px 2px rgba(15, 23, 42, 0.04)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                        flexShrink: 0,
                      }}
                    >
                      {/* Dòng 1: Badge mã khách (bỏ badge Quá hạn lặp ở góc phải) */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                        <span
                          style={{
                            fontSize: '10px',
                            fontWeight: 600,
                            padding: '2px 7px',
                            borderRadius: '5px',
                            background: col.id === 'closed' ? '#e0e7ff' : '#edf5ff',
                            color: col.id === 'closed' ? '#4338ca' : '#2575df',
                            maxWidth: '150px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {lead.customer_code || lead.ord_code || `#${lead.customer_id}`}
                        </span>
                        <span style={{ color: '#8091aa', fontSize: '10px', flexShrink: 0 }}>
                          {lead.phone_masked}
                        </span>
                      </div>

                      {/* Dòng 2: Tên khách hàng + Khu vực */}
                      <div>
                        <div
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 700,
                            color: '#1a335f',
                            lineHeight: 1.35,
                            wordBreak: 'break-word',
                          }}
                        >
                          {lead.customer_name}
                        </div>
                        <div
                          style={{
                            fontSize: '10.5px',
                            color: '#64748b',
                            marginTop: '2px',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={formatLocation(lead)}
                        >
                          {formatLocation(lead)}
                        </div>
                      </div>

                      {/* Dòng 3: Ghi chú mới nhất (tối đa 2 dòng) */}
                      <div style={{ minHeight: '16px' }}>
                        <LeadCardNotePreview
                          customerId={lead.customer_id}
                          sourceErp={lead.source_erp}
                          fallbackNote={lead.note}
                        />
                      </div>

                      {/* Dòng 4: Footer thời gian hẹn duy nhất (đỏ nếu quá hạn) */}
                      <div
                        style={{
                          marginTop: '2px',
                          paddingTop: '7px',
                          borderTop: '1px solid #f1f5f9',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '6px',
                          fontSize: '10.5px',
                        }}
                      >
                        <span
                          style={{
                            color: overdue ? '#e11d48' : '#64748b',
                            fontWeight: overdue ? 700 : 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                          title={overdue ? `Quá hạn · ${timeLabel}` : timeLabel}
                        >
                          {overdue ? `Quá hạn · ${timeLabel}` : timeLabel}
                        </span>
                      </div>
                    </div>
                  )
                })
              )}

              {/* Nút Tải thêm nằm cuối vùng cuộn của cột */}
              {hasMore && (
                <button
                  type="button"
                  onClick={() => onLoadMoreColumn(col.id)}
                  disabled={isLoading}
                  style={{
                    width: '100%',
                    height: '32px',
                    flexShrink: 0,
                    marginTop: '2px',
                    borderRadius: '7px',
                    border: '1px dashed #c4d5ec',
                    background: '#ffffff',
                    color: '#2575df',
                    fontSize: '11px',
                    fontWeight: 600,
                    cursor: isLoading ? 'wait' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '4px',
                  }}
                >
                  {isLoading ? (
                    <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} />
                  ) : (
                    <ChevronDown size={13} />
                  )}
                  <span>Tải thêm ({items.length}/{total.toLocaleString('vi-VN')})</span>
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default LeadKanbanBoard
