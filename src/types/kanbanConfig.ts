import dayjs from '../lib/dayjs'
import { CareStatusType, CustomerDto, ErpSource } from './api'

export interface KanbanColumnDef {
  id: string
  title: string
  color: string
  isDefault?: boolean
  erpStatus?: CareStatusType
  order: number
  createdAt?: string
  updatedAt?: string
}

export interface KanbanCustomerAssignment {
  customer_id: number
  column_id: string
  source_erp: ErpSource
  customer_code?: string
  customer_name: string
  phone_masked: string
  district?: string
  province?: string
  next_care_at?: string
  last_contact_at?: string
  note?: string
  assigned_by?: string
  updatedAt: string
}

export interface KanbanConfigFile {
  version: string
  updatedAt: string
  updatedBy?: string
  columns: KanbanColumnDef[]
  assignments: Record<string, KanbanCustomerAssignment>
}

export const KANBAN_COLOR_PRESETS = [
  { label: 'Xanh dương', value: '#2575df' },
  { label: 'Xanh ngọc', value: '#0bad79' },
  { label: 'Cam hổ phách', value: '#d97706' },
  { label: 'Xanh chàm', value: '#6366f1' },
  { label: 'Xanh da trời', value: '#0284c7' },
  { label: 'Tím', value: '#7c3aed' },
  { label: 'Đỏ hồng', value: '#e11d48' },
] as const

export const DEFAULT_KANBAN_COLUMNS: KanbanColumnDef[] = [
  {
    id: 'consulting',
    title: 'Đang tư vấn',
    color: '#2575df',
    isDefault: true,
    erpStatus: 'consulting',
    order: 0,
  },
  {
    id: 'callback',
    title: 'Hẹn gọi lại',
    color: '#d97706',
    isDefault: true,
    erpStatus: 'callback',
    order: 1,
  },
  {
    id: 'scheduled',
    title: 'Đã hẹn lịch',
    color: '#0bad79',
    isDefault: true,
    erpStatus: 'scheduled',
    order: 2,
  },
  {
    id: 'closed',
    title: 'Đã tạo đơn',
    color: '#6366f1',
    isDefault: true,
    erpStatus: 'closed',
    order: 3,
  },
]

export const defaultKanbanConfig: KanbanConfigFile = {
  version: '1.0',
  updatedAt: new Date().toISOString(),
  columns: DEFAULT_KANBAN_COLUMNS,
  assignments: {},
}

export const getKanbanAssignmentKey = (customerId: number, sourceErp: ErpSource): string =>
  `${sourceErp}_${customerId}`

/**
 * Đảm bảo danh sách cột luôn có đủ các cột mặc định hệ thống,
 * giữ nguyên tùy chỉnh tên/màu/thứ tự và các cột Admin tạo thêm.
 */
export function mergeWithDefaultColumns(savedColumns?: KanbanColumnDef[]): KanbanColumnDef[] {
  if (!savedColumns || savedColumns.length === 0) {
    return DEFAULT_KANBAN_COLUMNS.map((c) => ({ ...c }))
  }

  const byId = new Map<string, KanbanColumnDef>()
  savedColumns.forEach((col, idx) => {
    if (col && col.id && col.title) {
      byId.set(col.id, {
        ...col,
        order: typeof col.order === 'number' ? col.order : idx,
      })
    }
  })

  // Luôn đảm bảo các cột mặc định không bao giờ bị thiếu
  DEFAULT_KANBAN_COLUMNS.forEach((defCol) => {
    const existing = byId.get(defCol.id)
    if (!existing) {
      byId.set(defCol.id, { ...defCol })
    } else {
      byId.set(defCol.id, {
        ...defCol,
        ...existing,
        isDefault: true,
        erpStatus: defCol.erpStatus,
      })
    }
  })

  return Array.from(byId.values()).sort((a, b) => a.order - b.order)
}

/**
 * Xác định cột Kanban hiện tại của 1 khách hàng
 */
export function resolveCustomerColumnId(
  customer: Pick<CustomerDto, 'customer_id' | 'care_status' | 'source_erp'>,
  columns: KanbanColumnDef[],
  assignments: Record<string, KanbanCustomerAssignment>,
  activeErp: ErpSource,
): string {
  const erp = customer.source_erp || activeErp
  const key = getKanbanAssignmentKey(customer.customer_id, erp)
  const assigned = assignments[key]
  if (assigned && columns.some((c) => c.id === assigned.column_id)) {
    return assigned.column_id
  }

  if (customer.care_status === 'closed') return 'closed'
  if (customer.care_status === 'scheduled') return 'scheduled'
  if (customer.care_status === 'callback') return 'callback'
  return 'consulting'
}

/**
 * Kiểm tra xem lịch chăm sóc của khách hàng có bị quá hạn hay chưa
 */
export function isLeadOverdue(
  nextCareAt?: string | null,
  careStatus?: string | null,
): boolean {
  if (!nextCareAt || careStatus === 'closed') return false
  const parsed = dayjs(nextCareAt)
  if (!parsed.isValid() || parsed.year() < 2000 || parsed.year() > 2100) return false
  return parsed.isBefore(dayjs())
}

/**
 * Kiểm tra xem khách hàng có lịch cần xử lý trong hôm nay hoặc đã quá hạn không
 */
export function isLeadDueTodayOrOverdue(
  nextCareAt?: string | null,
  careStatus?: string | null,
): boolean {
  if (!nextCareAt || careStatus === 'closed') return false
  const parsed = dayjs(nextCareAt)
  if (!parsed.isValid() || parsed.year() < 2000 || parsed.year() > 2100) return false
  return parsed.valueOf() <= dayjs().endOf('day').valueOf()
}

export type TodaySortOrder = 'desc' | 'asc'

function getValidCareTimestamp(nextCareAt?: string | null): number | null {
  if (!nextCareAt) return null
  const parsed = dayjs(nextCareAt)
  if (!parsed.isValid() || parsed.year() < 2000 || parsed.year() > 2100) return null
  return parsed.valueOf()
}

/**
 * So sánh thời gian hẹn chăm sóc (mặc định 'desc': Mới nhất -> Cũ nhất).
 * Các bản ghi thiếu/lỗi thời gian luôn đẩy xuống cuối danh sách bất kể chiều sắp xếp.
 */
export function compareLeadCareTime(
  a?: string | null,
  b?: string | null,
  order: TodaySortOrder = 'desc',
): number {
  const tA = getValidCareTimestamp(a)
  const tB = getValidCareTimestamp(b)
  if (tA === null && tB === null) return 0
  if (tA === null) return 1
  if (tB === null) return -1
  return order === 'desc' ? tB - tA : tA - tB
}

/**
 * Chuyển 1 bản ghi assignment từ R2 sang CustomerDto để hiển thị thẻ tức thì trên cột Kanban
 */
export function assignmentToCustomerDto(a: KanbanCustomerAssignment): CustomerDto {
  return {
    customer_id: a.customer_id,
    customer_code: a.customer_code || `KH${a.customer_id}`,
    customer_name: a.customer_name,
    phone_masked: a.phone_masked,
    district: a.district,
    province: a.province,
    customer_status: 'potential',
    care_status: 'consulting',
    last_contact_at: a.last_contact_at || a.updatedAt,
    next_care_at: a.next_care_at,
    source_erp: a.source_erp,
    note: a.note,
  }
}
