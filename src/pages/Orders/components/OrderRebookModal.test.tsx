import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { OrderRebookModal } from './OrderRebookModal'
import type { OrderDto } from '../../../types/api'

const mutateAsync = vi.fn()
const notifyMock = vi.fn()

vi.mock('../../../hooks/useTelesale', () => ({
  useSaveCallResultMutation: () => ({ mutateAsync, isPending: false }),
}))
vi.mock('../../../hooks/useOrders', () => ({
  useBranchSlots: () => ({ data: [], isLoading: false }),
}))
vi.mock('../../../hooks/useEnums', () => ({
  useEnums: () => ({
    services: [{ code: 'fresh_one', label: 'Fresh One', price: 830000 }],
    doCanMang: [{ code: 'voi', label: 'Vòi thiên nga' }],
    machineProblems: [],
    moreRequest: [],
  }),
}))
vi.mock('../../../utils/notify', () => ({ notify: (m: string) => notifyMock(m) }))

const order = {
  order_id: 1,
  ord_code: 'KHZ1',
  customer_id: 99,
  ten_khach_hang: 'Tran Van Khanh',
  sdt_masked: '03******42',
  branch_id: 5,
  chi_nhanh: 'Chi nhánh Vinh',
  source_erp: 'locnuoc365',
} as unknown as OrderDto

const branches = [
  { id: 5, name: 'Chi nhánh Vinh', source_erp: 'locnuoc365' as const },
  { id: 6, name: 'Chi nhánh Hải Phòng', source_erp: 'locnuoc365' as const },
]

describe('OrderRebookModal', () => {
  beforeEach(() => {
    mutateAsync.mockReset()
    notifyMock.mockReset()
  })

  it('mặc định chọn chi nhánh của đơn cũ và hiển thị các trường lên đơn', () => {
    render(
      <OrderRebookModal order={order} branches={branches} fallbackErp="locnuoc365" onClose={vi.fn()} />,
    )
    expect((screen.getByLabelText(/Chi nhánh thực hiện/) as HTMLSelectElement).value).toBe('5')
    expect(screen.getByText('Fresh One')).toBeTruthy()
    expect(screen.getByText('Vòi thiên nga')).toBeTruthy()
    expect(screen.getByText(/Tình trạng lỗi máy/)).toBeTruthy()
  })

  it('báo lỗi khi thiếu customer_id và không gọi API', async () => {
    render(
      <OrderRebookModal
        order={{ ...order, customer_id: 0 }}
        branches={branches}
        fallbackErp="locnuoc365"
        onClose={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByText('Lên đơn hàng'))
    expect(notifyMock).toHaveBeenCalledWith('Thiếu customer_id - chưa lên đơn được')
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('bắt buộc ngày hẹn và dịch vụ trước khi gửi', () => {
    render(
      <OrderRebookModal order={order} branches={branches} fallbackErp="locnuoc365" onClose={vi.fn()} />,
    )
    fireEvent.click(screen.getByText('Lên đơn hàng'))
    expect(notifyMock).toHaveBeenCalledWith('Vui lòng chọn ngày hẹn.')
    expect(mutateAsync).not.toHaveBeenCalled()
  })

  it('gửi đơn mới result=closed với customer_id, chi nhánh, dịch vụ và đóng form', async () => {
    const onClose = vi.fn()
    mutateAsync.mockResolvedValue({})
    const { container } = render(
      <OrderRebookModal order={order} branches={branches} fallbackErp="locnuoc365" onClose={onClose} />,
    )
    fireEvent.change(screen.getByLabelText(/Chi nhánh thực hiện/), { target: { value: '6' } })
    const date = container.querySelector('input[type="date"]') as HTMLInputElement
    const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10)
    fireEvent.change(date, { target: { value: future } })
    const time = container.querySelector('input[type="time"]') as HTMLInputElement
    fireEvent.change(time, { target: { value: '09:30' } })
    fireEvent.click(screen.getByLabelText(/Fresh One/))
    fireEvent.click(screen.getByText('Lên đơn hàng'))

    await waitFor(() => expect(mutateAsync).toHaveBeenCalledTimes(1))
    const arg = mutateAsync.mock.calls[0][0]
    expect(arg.customerId).toBe(99)
    expect(arg.source_erp).toBe('locnuoc365')
    expect(arg.payload).toMatchObject({
      result: 'closed',
      branch_id: 6,
      ngay_hen_khach: future,
      gio_hen_khach: '09:30',
      services: ['fresh_one'],
    })
    expect(arg.idempotencyKey).toBeTruthy()
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })
})
