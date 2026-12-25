import { describe, expect, it } from 'vitest'
import type { OrderDto } from '../types/api'
import { ordersToCreatedLeads } from './orderLeads'

const order = (o: Partial<OrderDto>) =>
  ({
    order_id: 1,
    ord_code: 'KHZ1',
    customer_id: 10,
    ten_khach_hang: 'Khách A',
    sdt_masked: '03******42',
    status: 'cho_xac_nhan',
    trang_thai: 'Chờ xác nhận',
    goi_dich_vu: 'CLEAR',
    ngay_hen_khach: '2026-12-24',
    gio_hen_khach: '19:30',
    source_erp: 'locnuoc365',
    ...o,
  }) as OrderDto

describe('ordersToCreatedLeads', () => {
  it('bỏ đơn hoan_thanh và đơn thiếu customer_id, giữ các trạng thái còn lại', () => {
    const leads = ordersToCreatedLeads([
      order({ order_id: 1, customer_id: 10 }),
      order({ order_id: 2, customer_id: 11, status: 'hoan_thanh', trang_thai: 'Hoàn thành' }),
      order({ order_id: 3, customer_id: 0 }),
      order({ order_id: 4, customer_id: 12, status: 'tra_ve', trang_thai: 'Trả về' }),
    ])
    expect(leads.map((l) => l.customer_id)).toEqual([12, 10])
  })

  it('mỗi khách 1 thẻ theo đơn mới nhất', () => {
    const leads = ordersToCreatedLeads([
      order({ order_id: 1, ord_code: 'CU' }),
      order({ order_id: 5, ord_code: 'MOI' }),
    ])
    expect(leads).toHaveLength(1)
    expect(leads[0]).toMatchObject({
      ord_code: 'MOI',
      care_status: 'closed',
      next_care_at: '2026-12-24 19:30',
      note: 'Chờ xác nhận · CLEAR',
    })
  })

  it('che địa chỉ đầy đủ của đơn', () => {
    const dia_chi = 'Số 12 ngõ 34 Nguyễn Trãi, Thanh Xuân, Hà Nội'
    const [lead] = ordersToCreatedLeads([order({ dia_chi })])
    expect(lead.district).toContain('*')
    expect(lead.district).not.toContain('Số 12')
  })

  it('lọc theo chi nhánh', () => {
    const leads = ordersToCreatedLeads(
      [order({ customer_id: 10, branch_id: 3 }), order({ order_id: 2, customer_id: 11, branch_id: 5 })],
      5,
    )
    expect(leads.map((l) => l.customer_id)).toEqual([11])
  })
})
