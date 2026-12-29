import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../store/useAuthStore'

const mocks = vi.hoisted(() => ({
  users: [
    { id: 1, first_name: 'Quản Lý Mình', phan_quyen: 'truong_nhom' },
    { id: 11, first_name: 'Sale An', phan_quyen: 'nhan_vien' },
    { id: 12, first_name: 'Sale Bình', phan_quyen: 'nhan_vien' },
    { id: 13, first_name: 'Sale Ngoài Nhóm', phan_quyen: 'nhan_vien' },
  ],
  groups: [] as any[],
  roles: { users: {} as Record<string, any> },
  getOrders: vi.fn(),
  getAllOrdersInRange: vi.fn(),
}))

vi.mock('../../services/order.service', async (orig) => {
  const actual: any = await orig()
  const svc = { ...actual.default, getOrders: mocks.getOrders, getAllOrdersInRange: mocks.getAllOrdersInRange, getBranchSlots: async () => [] }
  return { ...actual, default: svc, orderService: svc }
})
vi.mock('../../services/telesale.service', async (orig) => {
  const actual: any = await orig()
  const svc = { ...actual.default, getCampaigns: async () => ({ items: [], total: 0 }) }
  return { ...actual, default: svc, telesaleService: svc }
})
vi.mock('../../hooks/useAuth', () => {
  const result = { data: mocks.users, isLoading: false }
  return { useUserLists: () => result }
})
vi.mock('../../hooks/useUserGroups', () => ({ useUserGroups: () => ({ groups: mocks.groups }) }))
vi.mock('../../hooks/useEnums', () => ({
  useEnums: () => ({ data: undefined }),
  useEnum: () => ({ data: [] }),
}))
vi.mock('../../hooks/useUserRoleConfig', async (orig) => ({
  ...(await orig<object>()),
  useUserRolesConfig: () => ({ data: mocks.roles, isLoading: false }),
}))
vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { Orders } from './index'

function renderOrders() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <Orders onOpenDialog={() => undefined} />
    </QueryClientProvider>,
  )
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const setUser = (phan_quyen: string, id = 1) =>
  useAuthStore.setState({
    activeErp: 'locnuoc365',
    user: { id, name: 'Quản Lý Mình', username: 'ql', role: 'x', phan_quyen } as any,
  })
const userIdsCalled = () => new Set(mocks.getOrders.mock.calls.map(([p]) => p.user_id))

describe('Đơn hàng: lọc theo thành viên', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.groups.length = 0
    mocks.roles.users = {}
    mocks.getOrders.mockResolvedValue({ items: [], total: 0 })
  })

  it('nhân viên thường: không có bộ lọc, không gửi user_id', async () => {
    setUser('nhan_vien', 11)
    renderOrders()
    await flush()
    expect(screen.queryByRole('button', { name: 'Lọc theo nhân sự' })).toBeNull()
    expect(userIdsCalled()).toEqual(new Set([undefined]))
  })

  it('admin: mặc định xem tất cả; chọn 1 thành viên thì gửi user_id của người đó', async () => {
    setUser('admin', 999)
    renderOrders()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([undefined]))

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    expect(within(list).getByText('Sale Ngoài Nhóm')).toBeInTheDocument()
    mocks.getOrders.mockClear()
    fireEvent.click(within(list).getByText('Sale Bình'))
    await flush()
    expect(userIdsCalled()).toEqual(new Set([12]))
  })

  it('trưởng nhóm: chỉ thấy thành viên trong nhóm và chỉ tải đơn của các thành viên đó', async () => {
    setUser('truong_nhom', 1)
    mocks.groups.push({
      id: 'g1', name: 'Nhóm A', type: 'ctv', source_erp: 'locnuoc365',
      leaderIds: ['1'], memberIds: ['11', '12'], createdAt: '', updatedAt: '',
    })
    renderOrders()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([11, 12]))

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    expect(within(list).getByText('Sale An')).toBeInTheDocument()
    expect(within(list).queryByText('Sale Ngoài Nhóm')).toBeNull()
  })

  it('trưởng nhóm chưa có nhóm: chỉ xem đơn của chính mình', async () => {
    setUser('truong_nhom', 1)
    renderOrders()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([1]))
  })

  it('admin chọn phần Cộng Tác Viên: tải một lần, chỉ hiện đơn do CTV chốt', async () => {
    mocks.roles.users = { 11: { role_type: 'sale_ctv' }, 13: { role_type: 'sale_ctv' } }
    setUser('admin', 999)
    const base = { ngay_hen_khach: '2026-12-29', gio_hen_khach: '10:00', source_erp: 'locnuoc365', status: 'moi', customer_id: 1 }
    mocks.getAllOrdersInRange.mockResolvedValue([
      { ...base, order_id: 1, ord_code: 'CTV1', nvkd_id: 11, ten_khach_hang: 'Khách CTV' },
      { ...base, order_id: 2, ord_code: 'CTY1', nvkd_id: 12, ten_khach_hang: 'Khách Công Ty' },
    ])
    renderOrders()
    await flush()
    expect(mocks.getAllOrdersInRange).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Cộng Tác Viên (2)' }))
    fireEvent.click(screen.getByRole('option', { name: 'Tất cả Cộng Tác Viên' }))
    await flush()
    expect(mocks.getAllOrdersInRange).toHaveBeenCalledTimes(1)
    expect(mocks.getAllOrdersInRange.mock.calls[0][0].user_id).toBeUndefined()
    expect(screen.getAllByText(/Khách CTV/).length).toBeGreaterThan(0)
    expect(screen.queryByText(/Khách Công Ty/)).toBeNull()
  })

  it('ERP trả 403: hiện cảnh báo ngoài phạm vi', async () => {
    setUser('admin', 999)
    renderOrders()
    await flush()
    mocks.getOrders.mockRejectedValue({ response: { status: 403 } })
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    fireEvent.click(screen.getByText('Sale An'))
    await flush()
    expect(screen.getByRole('alert')).toHaveTextContent(/ngoài phạm vi/)
  })
})
