import { CustomerDto, OrderDto } from '../types/api'
import { maskAddress } from './formatters'
import { isCompletedOrder } from './orderStats'

/** Chuyển 1 đơn hàng (API 11b) thành thẻ khách cho cột "Đã tạo đơn" trên bảng Kanban */
function orderToLead(o: OrderDto): CustomerDto {
  const date = String(o.ngay_hen_khach || '').slice(0, 10)
  return {
    customer_id: o.customer_id,
    customer_code: '',
    ord_code: o.ord_code,
    customer_name: o.ten_khach_hang,
    phone_masked: o.sdt_masked,
    // API 11b trả địa chỉ đầy đủ -> che như trang Đơn hàng
    district: o.dia_chi ? maskAddress(o.dia_chi) : undefined,
    customer_status: 'potential',
    care_status: 'closed',
    next_care_at: date ? `${date} ${o.gio_hen_khach || ''}`.trim() : undefined,
    source_erp: o.source_erp,
    note: [o.trang_thai, o.goi_dich_vu].filter(Boolean).join(' · ') || undefined,
  }
}

/**
 * Khách "Đã tạo đơn" suy ra từ danh sách đơn: bỏ đơn hoàn thành và đơn thiếu customer_id,
 * mỗi khách 1 thẻ (lấy đơn mới nhất), đơn mới nhất xếp trước.
 */
export function ordersToCreatedLeads(orders: OrderDto[], branchId?: number): CustomerDto[] {
  const seen = new Set<string>()
  return orders
    .filter(
      (o) =>
        Boolean(o.customer_id) &&
        !isCompletedOrder(o) &&
        (branchId === undefined || o.branch_id === undefined || o.branch_id === branchId),
    )
    .sort((a, b) => b.order_id - a.order_id)
    .filter((o) => {
      const k = `${o.source_erp || ''}:${o.customer_id}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .map(orderToLead)
}
