import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../../store/useAuthStore'

// --- Giả lập nguồn dữ liệu: danh sách nhân sự ERP, cấu hình vai trò, file nhóm trên R2 ---
// vi.hoisted: dữ liệu dùng trong vi.mock phải được khởi tạo trước khi các mock được đưa lên đầu file
const mockData = vi.hoisted(() => ({
  ERP_USERS: [
    { id: 10, first_name: 'Trưởng Nhóm An', contact_number: '0900000010', phan_quyen: 'truong_nhom' },
    { id: 11, first_name: 'Trưởng Nhóm Bình', contact_number: '0900000011', phan_quyen: 'tl' },
    { id: 1, first_name: 'Nhân Viên Cúc', contact_number: '0900000001', phan_quyen: 'nhan_vien' },
    { id: 2, first_name: 'Nhân Viên Dũng', contact_number: '0900000002', phan_quyen: 'nv' },
    { id: 99, first_name: 'Giám Đốc Em', contact_number: '0900000099', phan_quyen: 'gd' },
  ],
  r2Store: { version: '1.0', updatedAt: '', groups: [] } as {
    version: string
    updatedAt: string
    groups: any[]
  },
}))

vi.mock('../../hooks/useAuth', () => {
  const userListResult = { data: mockData.ERP_USERS, isLoading: false, refetch: () => undefined }
  return { useUserLists: () => userListResult }
})

vi.mock('../../hooks/useUserRoleConfig', () => {
  // Trả về cùng 1 object mỗi lần render (giống React Query) để tránh vòng lặp useEffect
  const roleConfigResult = {
    data: { version: '1.0', updatedAt: '2026-12-01T00:00:00Z', users: {} },
    isLoading: false,
    refetch: () => undefined,
  }
  const saveResult = { mutateAsync: async () => undefined, isPending: false }
  return {
    useUserRolesConfig: () => roleConfigResult,
    useSaveUserRolesConfigMutation: () => saveResult,
  }
})

vi.mock('../../services/userGroupConfig.service', () => {
  const service = {
    getConfig: vi.fn(async () => mockData.r2Store),
    updateGroups: vi.fn(async (mutate: (g: any[]) => any[]) => {
      mockData.r2Store = { ...mockData.r2Store, groups: mutate(mockData.r2Store.groups) }
      return mockData.r2Store
    }),
  }
  return { default: service, userGroupConfigService: service }
})

vi.mock('../../utils/notify', () => ({ notify: vi.fn() }))

import { UserManagement } from './index'

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <UserManagement />
    </QueryClientProvider>,
  )
}

const flush = () => act(async () => {})

describe('Quản lý nhóm CTV', () => {
  beforeEach(() => {
    mockData.r2Store = { version: '1.0', updatedAt: '2026-12-01T00:00:00Z', groups: [] }
    useAuthStore.setState({
      activeErp: 'locnuoc365',
      user: { id: 1000, name: 'Admin', username: 'admin', role: 'Admin', phan_quyen: 'admin' },
      isAuthenticated: true,
    })
  })

  it('tạo nhóm: chỉ liệt kê nhân sự Trưởng nhóm, lưu nhóm theo ERP đang dùng', async () => {
    renderPage()
    await flush()

    fireEvent.click(screen.getByRole('tab', { name: /Quản lý nhóm/ }))
    expect(screen.getByText('Chưa có nhóm nào')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Tạo nhóm CTV/ }))
    const leaderList = screen.getByRole('group', { name: 'Trưởng nhóm' })
    const memberList = screen.getByRole('group', { name: 'Thành viên' })
    expect(within(leaderList).getByText('Trưởng Nhóm An')).toBeInTheDocument()
    expect(within(leaderList).getByText('Trưởng Nhóm Bình')).toBeInTheDocument()
    // Danh sách trưởng nhóm hiển thị toàn bộ nhân sự, kể cả phân quyền Nhân viên
    expect(within(leaderList).getByText('Nhân Viên Cúc')).toBeInTheDocument()
    expect(within(leaderList).getByText('Giám Đốc Em')).toBeInTheDocument()
    // Danh sách thành viên hiện ngay khi tạo nhóm, chỉ gồm Nhân viên
    expect(within(memberList).getByText('Nhân Viên Cúc')).toBeInTheDocument()
    expect(within(memberList).getByText('Nhân Viên Dũng')).toBeInTheDocument()
    expect(within(memberList).queryByText('Trưởng Nhóm An')).toBeNull()

    // Tìm kiếm theo tên, gõ không dấu vẫn ra
    const search = screen.getByRole('textbox', { name: 'Tìm trong danh sách Trưởng nhóm' })
    fireEvent.change(search, { target: { value: 'binh' } })
    expect(within(leaderList).queryByText('Trưởng Nhóm An')).toBeNull()
    expect(within(leaderList).getByText('Trưởng Nhóm Bình')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'xyz' } })
    expect(within(leaderList).getByText('Không tìm thấy kết quả.')).toBeInTheDocument()
    fireEvent.change(search, { target: { value: '' } })

    // Thiếu trưởng nhóm → báo lỗi, không lưu
    fireEvent.change(screen.getByPlaceholderText(/Nhóm CTV Hà Đông/), { target: { value: 'Nhóm CTV 1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm' }))
    expect(screen.getByRole('alert')).toHaveTextContent(/trưởng nhóm/)

    // Chọn trưởng nhóm và thành viên ngay khi tạo
    fireEvent.click(within(leaderList).getByText('Trưởng Nhóm An'))
    fireEvent.click(within(memberList).getByText('Nhân Viên Cúc'))
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm' }))
    await flush()

    expect(mockData.r2Store.groups).toHaveLength(1)
    expect(mockData.r2Store.groups[0]).toMatchObject({
      name: 'Nhóm CTV 1',
      source_erp: 'locnuoc365',
      leaderIds: ['10'],
      memberIds: ['1'],
    })
    expect(screen.getByText('Nhóm CTV 1')).toBeInTheDocument()
  })

  it('chỉnh sửa nhóm: thêm nhiều trưởng nhóm và thành viên (chỉ hiện Nhân viên)', async () => {
    mockData.r2Store.groups = [
      {
        id: 'g1', name: 'Nhóm Đông', type: 'ctv', source_erp: 'locnuoc365',
        leaderIds: ['10'], memberIds: [], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      },
    ]
    renderPage()
    await flush()
    fireEvent.click(screen.getByRole('tab', { name: /Quản lý nhóm/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa nhóm Nhóm Đông' }))

    const leaderGroup = screen.getByRole('group', { name: 'Trưởng nhóm' })
    const memberGroup = screen.getByRole('group', { name: 'Thành viên' })
    expect(within(memberGroup).queryByText('Trưởng Nhóm An')).toBeNull()
    expect(within(memberGroup).queryByText('Giám Đốc Em')).toBeNull()

    fireEvent.click(within(leaderGroup).getByText('Trưởng Nhóm Bình'))
    fireEvent.click(within(memberGroup).getByText('Nhân Viên Cúc'))
    fireEvent.click(within(memberGroup).getByText('Nhân Viên Dũng'))
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nhóm' }))
    await flush()

    expect(mockData.r2Store.groups[0].leaderIds).toEqual(['10', '11'])
    expect(mockData.r2Store.groups[0].memberIds).toEqual(['1', '2'])
  })

  it('quy tắc: người đã chọn làm trưởng nhóm thì không chọn được làm thành viên (và ngược lại)', async () => {
    renderPage()
    await flush()
    fireEvent.click(screen.getByRole('tab', { name: /Quản lý nhóm/ }))
    fireEvent.click(screen.getByRole('button', { name: /Tạo nhóm CTV/ }))

    const leaderList = screen.getByRole('group', { name: 'Trưởng nhóm' })
    const memberList = screen.getByRole('group', { name: 'Thành viên' })
    const leaderCheckbox = (name: string) =>
      within(leaderList).getByText(name).closest('label')!.querySelector('input') as HTMLInputElement
    const memberCheckbox = (name: string) =>
      within(memberList).getByText(name).closest('label')!.querySelector('input') as HTMLInputElement

    // Chọn Nhân Viên Cúc làm trưởng nhóm → bị khóa ở danh sách thành viên
    fireEvent.click(leaderCheckbox('Nhân Viên Cúc'))
    expect(memberCheckbox('Nhân Viên Cúc')).toBeDisabled()
    expect(memberCheckbox('Nhân Viên Cúc')).not.toBeChecked()
    expect(within(memberList).getByText('Đang chọn làm trưởng nhóm')).toBeInTheDocument()
    expect(memberCheckbox('Nhân Viên Dũng')).not.toBeDisabled()

    // Chọn Nhân Viên Dũng làm thành viên → bị khóa ở danh sách trưởng nhóm
    fireEvent.click(memberCheckbox('Nhân Viên Dũng'))
    expect(leaderCheckbox('Nhân Viên Dũng')).toBeDisabled()
    expect(within(leaderList).getByText('Đang chọn làm thành viên')).toBeInTheDocument()

    // Bỏ chọn trưởng nhóm → mở khóa lại ở danh sách thành viên
    fireEvent.click(leaderCheckbox('Nhân Viên Cúc'))
    expect(memberCheckbox('Nhân Viên Cúc')).not.toBeDisabled()
  })

  it('nút Chỉnh sửa người dùng: gán nhóm cho nhân viên từ danh sách nhóm đã tạo', async () => {
    mockData.r2Store.groups = [
      {
        id: 'g1', name: 'Nhóm Đông', type: 'ctv', source_erp: 'locnuoc365',
        leaderIds: ['10'], memberIds: [], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'gz', name: 'Nhóm Zomzem', type: 'ctv', source_erp: 'zomzem',
        leaderIds: [], memberIds: [], createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z',
      },
    ]
    renderPage()
    await flush()

    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa Nhân Viên Cúc' }))
    const select = screen.getByRole('combobox', { name: /Nhóm/ })
    const options = within(select).getAllByRole('option').map((o) => o.textContent)
    // Chỉ hiện nhóm của ERP đang đăng nhập
    expect(options.some((t) => t?.includes('Nhóm Đông'))).toBe(true)
    expect(options.some((t) => t?.includes('Nhóm Zomzem'))).toBe(false)

    fireEvent.change(select, { target: { value: 'g1' } })
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }))
    await flush()

    expect(mockData.r2Store.groups.find((g) => g.id === 'g1')!.memberIds).toEqual(['1'])
  })

  it('danh sách nhân viên chỉ hiển thị phân quyền Nhân viên (nv) và Trưởng nhóm (tl)', async () => {
    renderPage()
    await flush()
    // Có: 2 trưởng nhóm (truong_nhom, tl) + 2 nhân viên (nhan_vien, nv)
    expect(screen.getByRole('button', { name: 'Chỉnh sửa Trưởng Nhóm An' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chỉnh sửa Trưởng Nhóm Bình' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chỉnh sửa Nhân Viên Cúc' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Chỉnh sửa Nhân Viên Dũng' })).toBeInTheDocument()
    // Không có: giám đốc (gd)
    expect(screen.queryByRole('button', { name: 'Chỉnh sửa Giám Đốc Em' })).toBeNull()
    // Số liệu và bộ lọc chức vụ chỉ tính nv + tl
    expect(screen.getByRole('tab', { name: /Danh sách nhân viên/ })).toHaveTextContent('4')
    const chucVu = screen.getByRole('option', { name: /Tất cả chức vụ \(4\)/ })
    expect(chucVu).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Trưởng nhóm \(2\)/ })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: /Nhân viên \(2\)/ })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: /Giám đốc/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /Trưởng phòng/ })).toBeNull()
    expect(screen.queryByRole('option', { name: /Tổ trưởng/ })).toBeNull()
  })
})
