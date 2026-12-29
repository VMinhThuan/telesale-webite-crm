import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import dayjs from '../../lib/dayjs'
import { useAuthStore } from '../../store/useAuthStore'

const mocks = vi.hoisted(() => ({
  users: [
    { id: 1, first_name: 'Mình', last_name: 'Quản Lý', phan_quyen: 'tl' },
    { id: 11, first_name: 'An', last_name: 'Thành Viên', phan_quyen: 'nv' },
    { id: 12, first_name: 'Bình', last_name: 'Thành Viên', phan_quyen: 'nv' },
    { id: 13, first_name: 'Ngoài Nhóm', last_name: 'Người', phan_quyen: 'nv' },
  ],
  groups: [] as any[],
  roles: { users: {} as Record<string, any> },
  userListArgs: vi.fn(),
  rows: [
    { user_id: 1, user_name: 'Dòng 1', tong_total_call: 1 },
    { user_id: 11, user_name: 'Dòng 11', tong_total_call: 10 },
    { user_id: 12, user_name: 'Dòng 12', tong_total_call: 20 },
    { user_id: 13, user_name: 'Dòng 13', tong_total_call: 40 },
  ],
  orders: [] as any[],
}))

vi.mock('../../hooks/useAuth', () => {
  const result = { data: mocks.users }
  return {
    useUserLists: (params?: unknown) => {
      mocks.userListArgs(params)
      return result
    },
  }
})
vi.mock('../../hooks/useUserGroups', () => ({ useUserGroups: () => ({ groups: mocks.groups }) }))
vi.mock('../../hooks/useTelesale', () => ({
  calculateCommission: () => 0,
  useCampaigns: () => ({ data: { items: [] } }),
  useDailyResultsList: () => ({ data: mocks.rows, isLoading: false }),
}))
vi.mock('../../hooks/useOrders', () => ({ useAllOrdersInRange: () => ({ data: mocks.orders }) }))
vi.mock('../../hooks/useUserRoleConfig', () => ({ useCanViewCommission: () => false, useUserRolesConfig: () => ({ data: mocks.roles, isLoading: false }) }))
vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { Reports } from './index'

function open(phan_quyen: string) {
  useAuthStore.setState({
    activeErp: 'locnuoc365',
    user: { id: 1, name: 'Quản Lý Mình', username: 'ql', role: 'x', phan_quyen } as any,
  })
  render(
    <MemoryRouter>
      <Reports />
    </MemoryRouter>,
  )
}
const filterButton = () => screen.getByRole('button', { name: 'Lọc theo nhân sự' })
/** Mở ô chọn, trả về tên các mục đang hiện (bỏ dòng chức danh) */
const optionTexts = () => {
  if (!screen.queryByRole('listbox')) fireEvent.click(filterButton())
  return within(screen.getByRole('listbox'))
    .getAllByRole('option')
    .map((o) => (o.querySelector('b') ?? o).textContent)
}
const totalCalls = () => screen.getByText('Tổng số cuộc gọi').parentElement?.querySelector('strong')?.textContent

describe('Báo cáo: phạm vi nhân viên theo quyền', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.groups.length = 0
    mocks.roles.users = {}
    mocks.orders = [11, 13].map((nvkd_id, i) => ({
      order_id: i + 1,
      nvkd_id,
      status: 'moi',
      ngay_hen_khach: dayjs().format('YYYY-MM-DD'),
    }))
  })
  const addGroup = () =>
    mocks.groups.push({ id: 'g', name: 'A', source_erp: 'locnuoc365', leaderIds: ['1'], memberIds: ['11', '12', '99'] })

  it('admin: thấy tất cả nhân viên, danh bạ không bị giới hạn phòng ban', () => {
    open('admin')
    expect(optionTexts()).toEqual([
      'Tất cả nhân viên',
      'Người Ngoài Nhóm',
      'Quản Lý Mình',
      'Thành Viên An',
      'Thành Viên Bình',
    ])
    expect(mocks.userListArgs.mock.calls.every(([p]) => p === undefined)).toBe(true)
    expect(totalCalls()).toBe('71')
    expect(screen.getByText('2 đơn')).toBeInTheDocument()
  })

  it('trưởng nhóm: danh sách, bảng, tổng và lịch hẹn chỉ gồm thành viên nhóm', () => {
    addGroup()
    open('truong_nhom')
    expect(optionTexts()).toEqual([
      'Tất cả thành viên nhóm',
      'Nhân sự #99',
      'Thành Viên An',
      'Thành Viên Bình',
    ])
    expect(totalCalls()).toBe('30')
    expect(screen.queryByText('Dòng 13')).toBeNull()
    expect(screen.queryByText('Dòng 1')).toBeNull()
    expect(screen.getByText('1 đơn')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('option', { name: /Thành Viên Bình/ }))
    expect(totalCalls()).toBe('20')
  })

  it('tìm theo tên không dấu, chọn xong thì số liệu theo người đó; trưởng nhóm không tìm ra người ngoài nhóm', () => {
    addGroup()
    open('truong_nhom')
    expect(filterButton()).toHaveTextContent('Tất cả thành viên nhóm (3)')
    fireEvent.click(filterButton())
    const search = screen.getByLabelText('Tìm nhân sự')
    fireEvent.change(search, { target: { value: 'ngoai nhom' } })
    expect(within(screen.getByRole('listbox')).queryAllByRole('option')).toHaveLength(0)
    fireEvent.change(search, { target: { value: 'binh' } })
    expect(optionTexts()).toEqual(['Thành Viên Bình'])
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option'))
    expect(filterButton()).toHaveTextContent('Thành Viên Bình')
    expect(totalCalls()).toBe('20')
  })

  it('mặc định lọc theo tag Sale CTV; đổi bộ lọc khác vẫn giữ phần CTV', () => {
    mocks.roles.users = { 12: { role_type: 'sale_ctv' }, 13: { role_type: 'sale_ctv' } }
    open('admin')
    expect(filterButton()).toHaveTextContent('Tất cả Cộng Tác Viên (2)')
    expect(totalCalls()).toBe('60')
    expect(screen.getByText('1 đơn')).toBeInTheDocument()
    expect(optionTexts()).toEqual(['Tất cả Cộng Tác Viên', 'Người Ngoài Nhóm', 'Thành Viên Bình'])
    fireEvent.change(screen.getByLabelText('Chọn cấp bậc'), { target: { value: 'agent' } })
    expect(totalCalls()).toBe('60')
    fireEvent.click(screen.getByRole('tab', { name: 'Toàn bộ nhân viên (3)' }))
    fireEvent.click(screen.getByRole('option', { name: 'Tất cả nhân viên' }))
    expect(totalCalls()).toBe('70')
  })

  it('trưởng nhóm: phần CTV chỉ gồm CTV trong nhóm', () => {
    mocks.roles.users = { 12: { role_type: 'sale_ctv' }, 13: { role_type: 'sale_ctv' } }
    addGroup()
    open('truong_nhom')
    expect(totalCalls()).toBe('20')
    expect(optionTexts()).toEqual(['Tất cả Cộng Tác Viên', 'Thành Viên Bình'])
  })

  it('trưởng nhóm chưa có thành viên: chỉ xem số liệu của mình', () => {
    open('truong_nhom')
    expect(optionTexts()).toEqual(['Của tôi (chưa có thành viên nhóm)'])
    expect(totalCalls()).toBe('1')
  })
})
