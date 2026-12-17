import { describe, expect, it } from 'vitest'
import { CustomerDto, OrderDto } from '../types/api'
import { compareByNextCare, customerScopeKey, mergeCustomerPages, mergeOrderPages } from './customerScope'

const c = (id: number, next?: string): CustomerDto => ({
  customer_id: id, customer_code: `K${id}`, customer_name: `KH ${id}`, phone_masked: '09******00',
  customer_status: 'potential', next_care_at: next,
})

describe('customerScope', () => {
  it('khóa truy vấn khác nhau theo phạm vi, không phụ thuộc thứ tự id', () => {
    expect(customerScopeKey({ mode: 'all' })).toBe('all')
    expect(customerScopeKey({ mode: 'user', userId: 3 })).toBe('user:3')
    expect(customerScopeKey({ mode: 'members', userIds: [5, 2] })).toBe(customerScopeKey({ mode: 'members', userIds: [2, 5] }))
  })
  it('sắp theo lịch gọi lại gần nhất trước, khách chưa có lịch xếp cuối', () => {
    const sorted = [c(1), c(2, '2026-12-20 09:00:00'), c(3, '2026-12-18 09:00:00')].sort(compareByNextCare)
    expect(sorted.map((x) => x.customer_id)).toEqual([3, 2, 1])
  })
  it('gộp nhiều nhân sự: sắp xếp, bỏ trùng, cắt đúng page_size, tổng cộng dồn', () => {
    const merged = mergeCustomerPages(
      [
        { items: [c(1, '2026-12-19 10:00:00'), c(2, '2026-12-21 10:00:00')], total: 50 },
        { items: [c(3, '2026-12-18 10:00:00'), c(1, '2026-12-19 10:00:00')], total: 30 },
      ],
      3,
    )
    expect(merged.items.map((x) => x.customer_id)).toEqual([3, 1, 2])
    expect(merged.total).toBe(80)
    expect(mergeCustomerPages([{ items: [c(1), c(2), c(3)], total: 3 }], 2).items).toHaveLength(2)
  })
})

describe('mergeOrderPages', () => {
  const o = (id: number, date: string, time: string): OrderDto =>
    ({ order_id: id, ngay_hen_khach: date, gio_hen_khach: time, source_erp: 'locnuoc365' }) as unknown as OrderDto

  it('gộp đơn của nhiều nhân sự theo lịch hẹn, bỏ trùng, tổng cộng dồn', () => {
    const merged = mergeOrderPages(
      [
        { items: [o(1, '2026-12-17', '09:00'), o(2, '2026-12-17', '13:00')], total: 40 },
        { items: [o(3, '2026-12-17', '08:00'), o(1, '2026-12-17', '09:00')], total: 25 },
      ],
      1,
      10,
    )
    expect(merged.items.map((x) => x.order_id)).toEqual([3, 1, 2])
    expect(merged.total).toBe(65)
  })

  it('cắt đúng cửa sổ của trang đang xem (mỗi nhân sự đã tải từ đầu)', () => {
    const items = [o(1, '2026-12-17', '08:00'), o(2, '2026-12-17', '09:00'), o(3, '2026-12-17', '10:00'), o(4, '2026-12-17', '11:00')]
    expect(mergeOrderPages([{ items, total: 4 }], 2, 2).items.map((x) => x.order_id)).toEqual([3, 4])
    expect(mergeOrderPages([{ items, total: 4 }], 3, 2).items).toEqual([])
  })
})
