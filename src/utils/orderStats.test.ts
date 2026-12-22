import { describe, expect, it } from 'vitest'
import { OrderDto } from '../types/api'
import { completedByDate, completedByUser, countCompletedOrders, isCompletedOrder } from './orderStats'

const o = (id: number, nvkd: number, status: string, date = '2026-12-21', trang_thai = ''): OrderDto =>
  ({ order_id: id, nvkd_id: nvkd, status, trang_thai, ngay_hen_khach: date }) as unknown as OrderDto

describe('thống kê đơn phát sinh từ danh sách đơn', () => {
  const orders = [
    o(1, 10, 'hoan_thanh'),
    o(2, 10, 'hoan_thanh', '2026-12-22'),
    o(3, 11, 'hoan_thanh'),
    o(4, 11, 'cho_xac_nhan'),
    o(5, 10, 'tra_ve'),
    o(6, 12, 'x', '2026-12-21', 'Hoàn thành'),
  ]

  it('chỉ đếm đơn status hoan_thanh (hoặc nhãn Hoàn thành)', () => {
    expect(isCompletedOrder(orders[0])).toBe(true)
    expect(isCompletedOrder(orders[3])).toBe(false)
    expect(isCompletedOrder(orders[5])).toBe(true)
    expect(countCompletedOrders(orders)).toBe(4)
  })

  it('lọc theo danh sách nhân viên', () => {
    expect(countCompletedOrders(orders, ['10'])).toBe(2)
  })

  it('gom theo nhân viên và theo ngày', () => {
    expect(completedByUser(orders).get('10')).toBe(2)
    expect(completedByUser(orders).get('11')).toBe(1)
    expect(completedByDate(orders).get('2026-12-21')).toBe(3)
    expect(completedByDate(orders).get('2026-12-22')).toBe(1)
  })
})
