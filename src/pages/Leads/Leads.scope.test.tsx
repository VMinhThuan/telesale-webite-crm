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
    { id: 20, first_name: 'Kế Toán Chi', phan_quyen: 'nhan_vien' },
  ],
  groups: [] as any[],
  getCustomers: vi.fn(),
}))

vi.mock('../../services/customer.service', () => {
  const svc = { getCustomers: mocks.getCustomers }
  return { default: svc, customerService: svc }
})
vi.mock('../../hooks/useAuth', () => {
  const result = { data: mocks.users, isLoading: false }
  return { useUserLists: () => result }
})
vi.mock('../../hooks/useUserGroups', () => ({ useUserGroups: () => ({ groups: mocks.groups }) }))
vi.mock('../../services/telesale.service', async (orig) => {
  const actual: any = await orig()
  const svc = {
    ...actual.default,
    getCampaigns: async () => ({ items: [], total: 0 }),
    getBranchSlots: async () => [],
  }
  return { ...actual, default: svc, telesaleService: svc }
})
vi.mock('../../services/kanbanConfig.service', async () => {
  const { defaultKanbanConfig } = await import('../../types/kanbanConfig')
  const svc = { getConfig: async () => defaultKanbanConfig }
  return { default: svc, kanbanConfigService: svc }
})
vi.mock('../../hooks/useCustomers', async (orig) => {
  const actual: any = await orig()
  return {
    ...actual,
    useCustomerDetail: () => ({ data: undefined, isLoading: false }),
    useSaveCareLogMutation: () => ({ mutate: () => undefined, mutateAsync: async () => undefined, isPending: false }),
  }
})
vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { Leads } from './index'

function renderLeads() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <Leads onOpenDialog={() => undefined} />
    </QueryClientProvider>,
  )
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 20)) })
const setUser = (phan_quyen: string, id = 1) =>
  useAuthStore.setState({
    activeErp: 'locnuoc365',
    user: { id, name: 'Quản Lý Mình', username: 'ql', role: 'x', phan_quyen } as any,
  })
const userIdsCalled = () => new Set(mocks.getCustomers.mock.calls.map(([p]) => p.user_id))

describe('Khách tiềm năng: lọc theo nhân sự', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.groups.length = 0
    mocks.getCustomers.mockResolvedValue({ items: [], total: 0 })
  })

  it('nhân viên thường: không có bộ lọc, không gửi user_id', async () => {
    setUser('nhan_vien', 11)
    renderLeads()
    await flush()
    expect(screen.queryByRole('button', { name: 'Lọc theo nhân sự' })).toBeNull()
    expect(userIdsCalled()).toEqual(new Set([undefined]))
  })

  it('admin: mặc định xem tất cả (không user_id); danh sách gồm mọi nhân sự', async () => {
    setUser('admin', 999)
    renderLeads()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([undefined]))

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    expect(within(list).getByText('Sale An')).toBeInTheDocument()
    expect(within(list).getByText('Sale Ngoài Nhóm')).toBeInTheDocument()
    expect(within(list).getByText('Kế Toán Chi')).toBeInTheDocument()

    mocks.getCustomers.mockClear()
    fireEvent.click(within(list).getByText('Sale Bình'))
    await flush()
    expect(userIdsCalled()).toEqual(new Set([12]))
  })

  it('trưởng nhóm: chỉ thấy thành viên trong nhóm và chỉ gọi dữ liệu của các thành viên đó', async () => {
    setUser('truong_nhom', 1)
    mocks.groups.push({
      id: 'g1', name: 'Nhóm A', type: 'ctv', source_erp: 'locnuoc365',
      leaderIds: ['1'], memberIds: ['11', '12'], createdAt: '', updatedAt: '',
    })
    renderLeads()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([11, 12]))
    expect(userIdsCalled().has(13)).toBe(false)
    expect(userIdsCalled().has(undefined)).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    const list = screen.getByRole('listbox', { name: 'Danh sách nhân sự' })
    expect(within(list).getByText('Sale An')).toBeInTheDocument()
    expect(within(list).queryByText('Sale Ngoài Nhóm')).toBeNull()
  })

  it('trưởng nhóm chưa có nhóm: xem khách của chính mình, không lộ khách người khác', async () => {
    setUser('truong_nhom', 1)
    renderLeads()
    await flush()
    expect(userIdsCalled()).toEqual(new Set([1]))
  })

  it('ERP trả 403: hiện cảnh báo ngoài phạm vi', async () => {
    setUser('admin', 999)
    renderLeads()
    await flush()
    mocks.getCustomers.mockRejectedValue({ response: { status: 403 } })
    fireEvent.click(screen.getByRole('button', { name: 'Lọc theo nhân sự' }))
    fireEvent.click(screen.getByText('Sale An'))
    await flush()
    expect(screen.getByRole('alert')).toHaveTextContent(/ngoài phạm vi/)
  })
})
