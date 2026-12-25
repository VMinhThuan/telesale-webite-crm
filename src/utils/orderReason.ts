import dayjs from '../lib/dayjs'
import { OrderDto, OrderLuiHuyLogDto } from '../types/api'

export type OrderReasonKind = 'tra_ve' | 'huy' | 'sai_may'

/** Loại kết thúc của đơn (theo mã status, dự phòng theo nhãn trang_thai) */
export function orderReasonKind(o: Pick<OrderDto, 'status' | 'trang_thai'>): OrderReasonKind | null {
  const s = (o.status || '').toLowerCase()
  if (s === 'tra_ve' || s === 'huy' || s === 'sai_may') return s
  const t = (o.trang_thai || '').toLowerCase()
  if (t.includes('trả về')) return 'tra_ve'
  if (t.includes('hủy')) return 'huy'
  if (t.includes('sai máy')) return 'sai_may'
  return null
}

/** API 11c cho xem tối đa 31 ngày/lần → lấy 15 ngày trước và sau ngày hẹn của đơn */
export function orderLogRange(o: Pick<OrderDto, 'ngay_hen_khach' | 'created_at'>) {
  const hen = dayjs(o.ngay_hen_khach)
  const created = dayjs(o.created_at)
  const center =
    o.ngay_hen_khach && hen.isValid() ? hen : o.created_at && created.isValid() ? created : dayjs()
  return {
    from_date: center.subtract(15, 'day').format('YYYY-MM-DD'),
    to_date: center.add(15, 'day').format('YYYY-MM-DD'),
  }
}

/** Lý do mới nhất khớp với loại kết thúc của đơn */
export function findOrderReason(
  logs: OrderLuiHuyLogDto[],
  order: Pick<OrderDto, 'order_id' | 'status' | 'trang_thai'>,
): { reason: string; by?: string; at?: string } | null {
  const kind = orderReasonKind(order)
  if (!kind) return null
  const found = logs
    .filter((l) => Number(l.order_id) === Number(order.order_id) && l.action === kind)
    .map((l) => ({
      reason: String(
        (kind === 'huy' ? l.huy_note || l.tra_ve_note : l.tra_ve_note || l.huy_note) || '',
      ).trim(),
      by: l.nvkd_name || undefined,
      at: l.created_at || undefined,
    }))
    .filter((r) => r.reason)
    .sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')))
  return found[0] || null
}
