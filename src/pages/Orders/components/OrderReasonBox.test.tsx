import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrderDto, OrderLuiHuyLogDto } from '../../../types/api'
import { orderLogRange } from '../../../utils/orderReason'

const mocks = vi.hoisted(() => ({ query: {} as any }))
vi.mock('../../../hooks/useOrders', () => ({ useOrderLuiHuyLogs: () => mocks.query }))
vi.mock('../../../hooks/useEnums', () => ({
  useEnums: () => ({ traVeNote: [{ code: 'out_vung', label: 'Out vùng' }], huyNote: [] }),
}))
import { OrderReasonBox } from './OrderReasonBox'

const order = (o: Partial<OrderDto>) =>
  ({ order_id: 7, status: 'tra_ve', trang_thai: 'Trả về', ngay_hen_khach: '2026-12-22', ...o }) as OrderDto
const log = (l: Partial<OrderLuiHuyLogDto>) =>
  ({ order_id: 7, action: 'tra_ve', nvkd_name: 'Lan', created_at: '2026-12-22 10:00:00', ...l }) as OrderLuiHuyLogDto

describe('OrderReasonBox', () => {
  beforeEach(() => {
    mocks.query = { data: [], isLoading: false, isError: false }
  })

  it('hiện lý do mới nhất của đúng đơn, đổi mã sang nhãn, kèm người và thời điểm', () => {
    mocks.query.data = [
      log({ tra_ve_note: 'Lý do cũ', created_at: '2026-12-20 08:00:00' }),
      log({ tra_ve_note: 'out_vung' }),
      log({ order_id: 8, tra_ve_note: 'Đơn khác', created_at: '2026-12-23 08:00:00' }),
    ]
    render(<OrderReasonBox order={order({})} />)
    expect(screen.getByText(/Out vùng/)).toBeInTheDocument()
    expect(screen.getByText('Lan · 10:00 · 22/12/2026')).toBeInTheDocument()
    expect(screen.queryByText(/Đơn khác|Lý do cũ/)).toBeNull()
  })

  it('đơn hủy dùng huy_note', () => {
    mocks.query.data = [log({ tra_ve_note: 'Trả' }), log({ action: 'huy', huy_note: 'Khách đổi ý' })]
    render(<OrderReasonBox order={order({ status: 'huy', trang_thai: 'Hủy' })} />)
    expect(screen.getByText('Lý do hủy:')).toBeInTheDocument()
    expect(screen.getByText(/Khách đổi ý/)).toBeInTheDocument()
  })

  it('không hiện khi đơn đang chạy hoặc không có nhật ký; báo khi tải lỗi', () => {
    const { container, rerender } = render(
      <OrderReasonBox order={order({ status: 'hoan_thanh', trang_thai: 'Hoàn thành' })} />,
    )
    expect(container).toBeEmptyDOMElement()
    rerender(<OrderReasonBox order={order({})} />)
    expect(container).toBeEmptyDOMElement()
    mocks.query = { data: undefined, isLoading: false, isError: true }
    rerender(<OrderReasonBox order={order({})} />)
    expect(screen.getByText(/Không tải được/)).toBeInTheDocument()
  })

  it('khoảng ngày truy vấn đúng 31 ngày quanh ngày hẹn', () => {
    expect(orderLogRange(order({}))).toEqual({ from_date: '2026-12-07', to_date: '2027-01-06' })
  })
})
