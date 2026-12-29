import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../store/useAuthStore'

const mocks = vi.hoisted(() => {
  const users = [
    { id: 1, first_name: 'Quản Lý Mình', phan_quyen: 'truong_nhom' },
    { id: 11, first_name: 'Thành Viên An', phan_quyen: 'nhan_vien' },
    { id: 12, first_name: 'Thành Viên Bình', phan_quyen: 'nhan_vien' },
    { id: 13, first_name: 'Người Ngoài Nhóm', phan_quyen: 'nhan_vien' },
  ]
  const row = (id: number, name: string, calls: number, extra: any = {}) => ({
    user_id: id, user_name: name, tong_total_call: calls, tong_call_answer: Math.floor(calls / 2),
    tong_giu_lai_cs: 0, tong_hen_goi_lai: 0, tong_da_chot: 1, tong_don_tra_ve: 0,
    tong_don_da_xac_nhan: 0, tong_tg_dam_thoai: 0, ...extra,
  })
  const svc = {
    getDailyResults: vi.fn(),
    getDailyResultsList: vi.fn(),
    getAttendance: vi.fn(async () => ({ items: [], total: 0 })),
  }
  const groups: any[] = []
  const roles = { users: {} as Record<string, any> }
  return { users, row, svc, groups, roles }
})

vi.mock('../../services/telesale.service', () => ({
  default: mocks.svc,
  telesaleService: mocks.svc,
}))
vi.mock('../../hooks/useAuth', () => {
  const result = { data: mocks.users, isLoading: false }
  return { useUserLists: () => result }
})
vi.mock('../../hooks/useUserGroups', () => ({
  useUserGroups: () => ({ groups: mocks.groups }),
}))
vi.mock('../../hooks/useOrders', () => {
  const empty = { data: { items: [] } }
  const count = { data: 0 }
  return {
    useOrdersList: () => empty,
    useCompletedOrderCount: () => count,
    fetchOrdersForDashboardScope: async () => [],
  }
})
vi.mock('../../hooks/useCustomers', () => ({ useCustomersList: () => ({ data: { items: [] } }) }))
vi.mock('../../hooks/useUserRoleConfig', () => ({ useCanViewCommission: () => false, useUserRolesConfig: () => ({ data: mocks.roles, isLoading: false }) }))
vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { Dashboard } from './index'

function renderDashboard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 5)) })
const setUser = (phan_quyen: string, id = 1) =>
  useAuthStore.setState({
    activeErp: 'locnuoc365',
    user: { id, name: 'Quản Lý Mình', username: 'ql', role: 'x', phan_quyen } as any,
  })

describe('Tổng quan: lọc theo nhân sự', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.groups.length = 0
    mocks.roles.users = {}
    mocks.svc.getDailyResults.mockImplementation(async (arg: any) =>
      arg?.user_id ? mocks.row(arg.user_id, `NV ${arg.user_id}`, 100 + arg.user_id) : mocks.row(1, 'Mình', 7),
    )
    mocks.svc.getDailyResultsList.mockResolvedValue([
      mocks.row(11, 'An', 10), mocks.row(12, 'Bình', 20), mocks.row(13, 'Ngoài', 40), mocks.row(1, 'Mình', 7),
    ])
  })

  it('nhân viên thường: không có bộ lọc, gọi API như cũ (không user_id)', async () => {
    setUser('nhan_vien', 11)
    renderDashboard()
    await flush()
    expect(screen.queryByRole('button', { name: 'Lọc theo nhân sự' })).toBeNull()
    expect(mocks.svc.getDailyResults).toHaveBeenCalled()
    expect(mocks.svc.getDailyResults.mock.calls.every(([a]) => !a?.user_id)).toBe(true)
    expect(mocks.svc.getDailyResultsList).not.toHaveBeenCalled()
  })

  it('admin, chưa ai gắn tag CTV: cộng tất cả nhân viên; chọn 1 người thì hiện số liệu người đó', async () => {
    setUser('admin')
    renderDashboard()
    await flush()
    // 10+20+40+7 = 77 lượt gọi (tất cả dòng ERP trả về)
    expect(screen.getByText(/Trong tổng 77 lượt gọi/)).toBeInTheDocument()
    expect(screen.getByText(/Tất cả nhân viên/, { selector: 'b' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    // Admin thấy mọi nhân sự (trừ bản thân, có mục "Của tôi" riêng)
    expect(within(list).getByText('Người Ngoài Nhóm')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Tìm nhân sự'), { target: { value: 'binh' } })
    expect(within(list).queryByText('Thành Viên An')).toBeNull()
    fireEvent.click(within(list).getByText('Thành Viên Bình'))
    await flush()

    expect(mocks.svc.getDailyResults).toHaveBeenCalledWith(expect.objectContaining({ user_id: 12 }))
    expect(screen.getByText(/Trong tổng 112 lượt gọi/)).toBeInTheDocument()
    expect(screen.getByText('Thành Viên Bình', { selector: 'b' })).toBeInTheDocument()
  })

  it('admin: mặc định lọc theo người gắn tag Sale CTV, chuyển được sang toàn bộ nhân viên', async () => {
    mocks.roles.users = { 11: { role_type: 'sale_ctv' }, 13: { role_type: 'sale_ctv' } }
    setUser('admin')
    renderDashboard()
    await flush()
    // An (10) + Ngoài nhóm (40)
    expect(screen.getByText(/Trong tổng 50 lượt gọi/)).toBeInTheDocument()
    expect(screen.getByText('Tất cả Cộng Tác Viên', { selector: 'b' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox')
    expect(within(list).getByText('Thành Viên An')).toBeInTheDocument()
    expect(within(list).queryByText('Thành Viên Bình')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: /Toàn bộ nhân viên/ }))
    expect(within(list).getByText('Thành Viên Bình')).toBeInTheDocument()
    fireEvent.click(within(list).getByText('Tất cả nhân viên'))
    await flush()
    expect(screen.getByText(/Trong tổng 77 lượt gọi/)).toBeInTheDocument()
  })

  it('trưởng nhóm: mặc định chỉ tính CTV trong nhóm mình, không lộ CTV ngoài nhóm', async () => {
    mocks.roles.users = { 11: { role_type: 'sale_ctv' }, 13: { role_type: 'sale_ctv' } }
    setUser('truong_nhom', 1)
    mocks.groups.push({ id: 'g1', name: 'A', source_erp: 'locnuoc365', leaderIds: ['1'], memberIds: ['11', '12'] })
    renderDashboard()
    await flush()
    expect(screen.getByText(/Trong tổng 10 lượt gọi/)).toBeInTheDocument()
  })

  it('admin chọn "Của tôi": gửi user_id của chính mình (không lấy nhầm dòng đầu danh sách)', async () => {
    setUser('admin', 1)
    renderDashboard()
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    fireEvent.click(screen.getByRole('option', { name: /Của tôi/ }))
    await flush()
    expect(mocks.svc.getDailyResults).toHaveBeenCalledWith(expect.objectContaining({ user_id: 1 }))
  })

  it('trưởng nhóm: chỉ thấy và cộng dồn thành viên trong nhóm của mình', async () => {
    setUser('truong_nhom', 1)
    mocks.groups.push({
      id: 'g1', name: 'Nhóm A', type: 'ctv', source_erp: 'locnuoc365',
      leaderIds: ['1'], memberIds: ['11', '12'], createdAt: '', updatedAt: '',
    })
    renderDashboard()
    await flush()
    // chỉ An (10) + Bình (20) = 30; bỏ "Ngoài nhóm" (40) và chính mình (7)
    expect(screen.getByText(/Trong tổng 30 lượt gọi/)).toBeInTheDocument()
    expect(screen.getByText(/2\/2 người có số liệu/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    expect(within(list).getByText('Thành Viên An')).toBeInTheDocument()
    expect(within(list).getByText('Thành Viên Bình')).toBeInTheDocument()
    expect(within(list).queryByText('Người Ngoài Nhóm')).toBeNull()
    expect(within(list).getByText(/Tất cả thành viên nhóm/)).toBeInTheDocument()
  })

  it('trưởng nhóm chưa có nhóm: không có nhân sự để chọn, tự xem số liệu của mình', async () => {
    setUser('truong_nhom', 1)
    renderDashboard()
    await flush()
    expect(mocks.svc.getDailyResults).toHaveBeenCalledWith(expect.objectContaining({ user_id: 1 }))
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    expect(screen.getByText(/Bạn chưa có thành viên nào trong nhóm/)).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Tất cả thành viên nhóm/ })).toBeDisabled()
  })

  it('ERP trả 403 khi xem nhân sự ngoài phạm vi: hiện cảnh báo rõ ràng', async () => {
    setUser('admin')
    renderDashboard()
    await flush()
    mocks.svc.getDailyResults.mockRejectedValue({ response: { status: 403 } })
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    fireEvent.click(screen.getByText('Thành Viên An'))
    await flush()
    expect(screen.getByRole('alert')).toHaveTextContent(/ngoài phạm vi/)
  })
})
