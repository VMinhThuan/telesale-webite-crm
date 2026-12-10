import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LeadKanbanBoard } from './LeadKanbanBoard'
import { CustomerDto } from '../../../types/api'
import {
  compareLeadCareTime,
  DEFAULT_KANBAN_COLUMNS,
  KanbanColumnDef,
} from '../../../types/kanbanConfig'

vi.mock('../../../hooks/useCustomers', () => ({
  useCustomerHistory: vi.fn(() => ({ data: [], isLoading: false })),
}))

describe('LeadKanbanBoard Component Tests', () => {
  const columns: KanbanColumnDef[] = [
    ...DEFAULT_KANBAN_COLUMNS,
    {
      id: 'custom_verify',
      title: 'Hẹn gọi để xác minh',
      color: '#0284c7',
      isDefault: false,
      order: 4,
    },
  ]

  const mockLead1: CustomerDto = {
    customer_id: 101,
    customer_code: 'KH101',
    customer_name: 'Chị Hạnh',
    phone_masked: '09******12',
    district: 'Gò Vấp',
    customer_status: 'potential',
    care_status: 'consulting',
    next_care_at: '2020-01-01 10:30:00',
    note: 'Gọi lại sau giờ họp để hỏi nhà có dùng máy.',
    source_erp: 'zomzem',
  }

  const mockLead2: CustomerDto = {
    customer_id: 102,
    customer_code: 'KH102',
    customer_name: 'Anh Dũng',
    phone_masked: '09******34',
    district: 'Bình Tân',
    customer_status: 'potential',
    care_status: 'consulting',
    next_care_at: '2099-12-31 14:00:00',
    note: 'Gửi thông tin gói vệ sinh qua Zalo.',
    source_erp: 'zomzem',
  }

  it('chế độ Kanban: hiển thị đầy đủ các cột mặc định + cột tạo thêm và gọi onSelectCustomer khi bấm thẻ', () => {
    const onSelect = vi.fn()
    render(
      <LeadKanbanBoard
        viewMode="kanban"
        columns={columns}
        activeColumnFilter="all"
        columnItemsMap={{
          consulting: [mockLead2],
          callback: [],
          scheduled: [],
          closed: [],
          custom_verify: [mockLead1],
        }}
        columnTotalMap={{
          consulting: 1,
          callback: 0,
          scheduled: 0,
          closed: 0,
          custom_verify: 1,
        }}
        columnLoadingMap={{}}
        onLoadMoreColumn={vi.fn()}
        todayItems={[]}
        selectedCustomerId={101}
        onSelectCustomer={onSelect}
        onMoveCustomerToColumn={vi.fn()}
      />,
    )

    expect(screen.getByText('Đang tư vấn')).toBeInTheDocument()
    expect(screen.getByText('Hẹn gọi để xác minh')).toBeInTheDocument()
    expect(screen.getByText('Chị Hạnh')).toBeInTheDocument()
    expect(screen.getByText('Anh Dũng')).toBeInTheDocument()
    // Không lặp badge 'Quá hạn' độc lập ở góc trên; chỉ hiển thị 1 dòng duy nhất kèm năm (2020)
    expect(screen.queryByText('Quá hạn')).not.toBeInTheDocument()
    expect(screen.getByText('Quá hạn · 10:30 · 01/01/2020')).toBeInTheDocument()

    fireEvent.click(screen.getByText('Anh Dũng'))
    expect(onSelect).toHaveBeenCalledWith(mockLead2)
  })

  it('chế độ Việc hôm nay: hỗ trợ lọc Đúng hôm nay / Quá hạn và nút Tải thêm', () => {
    const onSelect = vi.fn()
    const onLoadMoreToday = vi.fn()
    render(
      <LeadKanbanBoard
        viewMode="today"
        columns={columns}
        activeColumnFilter="all"
        columnItemsMap={{}}
        columnTotalMap={{}}
        columnLoadingMap={{}}
        onLoadMoreColumn={vi.fn()}
        todayItems={[
          { lead: mockLead1, column: columns[4], isOverdue: true },
          { lead: mockLead2, column: columns[0], isOverdue: false },
        ]}
        todayTotal={120}
        hasMoreToday
        onLoadMoreToday={onLoadMoreToday}
        selectedCustomerId={101}
        onSelectCustomer={onSelect}
        onMoveCustomerToColumn={vi.fn()}
      />,
    )

    expect(screen.getByText('Chị Hạnh')).toBeInTheDocument()
    expect(screen.getByText('Anh Dũng')).toBeInTheDocument()
    expect(screen.getByText('Quá hạn · 10:30 · 01/01/2020')).toBeInTheDocument()

    // Mặc định xếp Mới nhất trước (2099 trước 2020)
    const rowsDesc = screen.getAllByRole('button').filter((el) => el.classList.contains('today-lead-row'))
    expect(rowsDesc[0]).toHaveTextContent('Anh Dũng')
    expect(rowsDesc[1]).toHaveTextContent('Chị Hạnh')

    // Đảo chiều sang Cũ nhất trước -> 2020 lên đầu
    fireEvent.click(screen.getByRole('button', { name: /Mới nhất trước/ }))
    expect(screen.getByRole('button', { name: /Cũ nhất trước/ })).toBeInTheDocument()
    const rowsAsc = screen.getAllByRole('button').filter((el) => el.classList.contains('today-lead-row'))
    expect(rowsAsc[0]).toHaveTextContent('Chị Hạnh')
    expect(rowsAsc[1]).toHaveTextContent('Anh Dũng')

    // Bấm bộ lọc nhanh 'Đúng hôm nay' -> ẩn khách quá hạn (Chị Hạnh), giữ Anh Dũng
    fireEvent.click(screen.getByRole('button', { name: /Đúng hôm nay/ }))
    expect(screen.queryByText('Chị Hạnh')).not.toBeInTheDocument()
    expect(screen.getByText('Anh Dũng')).toBeInTheDocument()

    // Bấm bộ lọc nhanh 'Quá hạn' -> chỉ hiện Chị Hạnh
    fireEvent.click(screen.getByRole('button', { name: /Quá hạn/ }))
    expect(screen.getByText('Chị Hạnh')).toBeInTheDocument()
    expect(screen.queryByText('Anh Dũng')).not.toBeInTheDocument()

    // Bấm nút Tải thêm việc hôm nay
    fireEvent.click(screen.getByRole('button', { name: /Tải thêm việc hôm nay/ }))
    expect(onLoadMoreToday).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByText('Chị Hạnh'))
    expect(onSelect).toHaveBeenCalledWith(mockLead1)
  })

  it('lọc theo 1 cột cụ thể chỉ hiển thị cột được chọn', () => {
    render(
      <LeadKanbanBoard
        viewMode="kanban"
        columns={columns}
        activeColumnFilter="custom_verify"
        columnItemsMap={{
          consulting: [mockLead2],
          custom_verify: [mockLead1],
        }}
        columnTotalMap={{ consulting: 1, custom_verify: 1 }}
        columnLoadingMap={{}}
        onLoadMoreColumn={vi.fn()}
        todayItems={[]}
        selectedCustomerId={null}
        onSelectCustomer={vi.fn()}
        onMoveCustomerToColumn={vi.fn()}
      />,
    )

    expect(screen.getByText('Hẹn gọi để xác minh')).toBeInTheDocument()
    expect(screen.queryByText('Đang tư vấn')).not.toBeInTheDocument()
  })

  it('compareLeadCareTime: sắp xếp đúng chiều desc/asc và đẩy lịch trống/lỗi xuống cuối', () => {
    const dates = ['2016-10-24 14:03:00', null, '2026-12-10 08:30:00', 'invalid-date', '2024-06-28 08:00:00']
    const desc = [...dates].sort((a, b) => compareLeadCareTime(a, b, 'desc'))
    expect(desc.slice(0, 3)).toEqual([
      '2026-12-10 08:30:00',
      '2024-06-28 08:00:00',
      '2016-10-24 14:03:00',
    ])

    const asc = [...dates].sort((a, b) => compareLeadCareTime(a, b, 'asc'))
    expect(asc.slice(0, 3)).toEqual([
      '2016-10-24 14:03:00',
      '2024-06-28 08:00:00',
      '2026-12-10 08:30:00',
    ])
  })
})
