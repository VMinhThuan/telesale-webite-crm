import { CustomerDto, OrderDto } from '../types/api'

/**
 * Phạm vi khách hàng trên trang Khách tiềm năng:
 *  - all: không gửi user_id, ERP tự giới hạn theo quyền của người đăng nhập
 *  - user: khách của 1 nhân sự (gửi user_id; ERP trả 403 nếu ngoài phạm vi)
 *  - members: khách của nhiều nhân sự (trưởng nhóm xem cả nhóm): gọi từng người rồi gộp
 *  - among: admin xem một tập nhân sự lớn (VD toàn bộ CTV). Đơn hàng: tải một lần rồi lọc theo người chốt;
 *    khách: ERP chỉ lọc được từng người nên vẫn gọi từng người, có giới hạn số request cùng lúc
 */
export type CustomerScope =
  | { mode: 'all' }
  | { mode: 'user'; userId: number }
  | { mode: 'members'; userIds: number[] }
  | { mode: 'among'; userIds: number[] }

export function customerScopeKey(scope: CustomerScope): string {
  switch (scope.mode) {
    case 'all':
      return 'all'
    case 'user':
      return `user:${scope.userId}`
    case 'members':
    case 'among':
      return `${scope.mode}:${[...scope.userIds].sort((a, b) => a - b).join(',')}`
  }
}

/** Lịch gọi lại gần nhất trước, khách chưa có lịch xếp cuối (cùng quy tắc sắp xếp của ERP) */
export function compareByNextCare(a: CustomerDto, b: CustomerDto): number {
  const ta = a.next_care_at ? Date.parse(a.next_care_at.replace(' ', 'T')) : Infinity
  const tb = b.next_care_at ? Date.parse(b.next_care_at.replace(' ', 'T')) : Infinity
  if (ta === tb) return 0
  return ta < tb ? -1 : 1
}

/** Gộp kết quả của nhiều nhân sự thành 1 trang: sắp theo lịch gọi lại, cắt đúng page_size, tổng = tổng các nhân sự */
export function mergeCustomerPages(
  pages: Array<{ items: CustomerDto[]; total: number }>,
  pageSize: number,
): { items: CustomerDto[]; total: number } {
  const seen = new Set<number>()
  const items = pages
    .flatMap((p) => p.items)
    .filter((c) => (seen.has(c.customer_id) ? false : (seen.add(c.customer_id), true)))
    .sort(compareByNextCare)
    .slice(0, pageSize)
  return { items, total: pages.reduce((s, p) => s + p.total, 0) }
}

/** Phạm vi nhân sự dùng chung cho mọi màn có bộ lọc nhân sự (khách, đơn hàng...) */
export type UserScope = CustomerScope

/** Khóa sắp xếp lịch hẹn của đơn: ngày hẹn + giờ hẹn (ERP trả đơn theo thứ tự này) */
function orderAppointmentKey(o: OrderDto): string {
  return `${o.ngay_hen_khach || ''} ${o.gio_hen_khach || ''}`
}

/**
 * Gộp trang đơn hàng của nhiều nhân sự. Mỗi nhân sự đã được tải từ đầu tới hết trang đang xem
 * (start = 0), nên sắp theo lịch hẹn rồi cắt đúng cửa sổ của trang đó là chính xác.
 */
export function mergeOrderPages(
  pages: Array<{ items: OrderDto[]; total: number }>,
  page: number,
  pageSize: number,
): { items: OrderDto[]; total: number } {
  const seen = new Set<string>()
  const all = pages
    .flatMap((p) => p.items)
    .filter((o) => {
      const k = `${o.source_erp || ''}:${o.order_id}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => {
      const ka = orderAppointmentKey(a)
      const kb = orderAppointmentKey(b)
      return ka === kb ? a.order_id - b.order_id : ka < kb ? -1 : 1
    })
  const start = (Math.max(page, 1) - 1) * pageSize
  return { items: all.slice(start, start + pageSize), total: pages.reduce((s, p) => s + p.total, 0) }
}
