import { OrderDto } from '../types/api'

const stripAccents = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')

/** Đơn đã hoàn thành: `status = hoan_thanh` (API 11b) hoặc nhãn tiếng Việt "Hoàn thành" */
export function isCompletedOrder(o: Pick<OrderDto, 'status' | 'trang_thai'>): boolean {
  const s = String(o.status || '').trim().toLowerCase()
  if (s === 'hoan_thanh') return true
  const t = stripAccents(String(o.trang_thai || '')).trim().toLowerCase()
  return t === 'hoan thanh' || t === 'hoan_thanh'
}

/** Đơn phát sinh = số đơn hoàn thành. allowedIds (nếu có) giới hạn theo nhân viên chốt đơn (nvkd_id) */
export function countCompletedOrders(orders: OrderDto[], allowedIds?: string[] | null): number {
  const allowed = allowedIds ? new Set(allowedIds.map(String)) : null
  return orders.filter(
    (o) => isCompletedOrder(o) && (!allowed || allowed.has(String(o.nvkd_id))),
  ).length
}

/** Số đơn hoàn thành theo từng nhân viên (key = nvkd_id) */
export function completedByUser(orders: OrderDto[]): Map<string, number> {
  const map = new Map<string, number>()
  orders.forEach((o) => {
    if (!isCompletedOrder(o)) return
    const k = String(o.nvkd_id)
    map.set(k, (map.get(k) || 0) + 1)
  })
  return map
}

/** Số đơn hoàn thành theo từng ngày hẹn (key = YYYY-MM-DD) */
export function completedByDate(orders: OrderDto[], allowedIds?: string[] | null): Map<string, number> {
  const allowed = allowedIds ? new Set(allowedIds.map(String)) : null
  const map = new Map<string, number>()
  orders.forEach((o) => {
    if (!isCompletedOrder(o)) return
    if (allowed && !allowed.has(String(o.nvkd_id))) return
    const k = String(o.ngay_hen_khach || '').slice(0, 10)
    if (k) map.set(k, (map.get(k) || 0) + 1)
  })
  return map
}
