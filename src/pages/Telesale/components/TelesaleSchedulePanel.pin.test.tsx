import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TelesaleSchedulePanel, TelesaleScheduleBranchItem } from './TelesaleSchedulePanel'

vi.mock('../../../hooks/useOrders', () => ({
  useBranchSlots: vi.fn(() => ({ data: [], isLoading: false, refetch: vi.fn() })),
}))

const branches: TelesaleScheduleBranchItem[] = [
  { key: 'locnuoc365_3', id: 3, name: 'Chi Nhánh Đại Kim', source_erp: 'locnuoc365' },
  { key: 'locnuoc365_6', id: 6, name: 'Chi Nhánh Bắc Giang', source_erp: 'locnuoc365' },
  { key: 'locnuoc365_9', id: 9, name: 'Chi nhánh Vinh', source_erp: 'locnuoc365' },
]

const baseProps = {
  branchName: 'Chi Nhánh Đại Kim',
  branchId: 3,
  availableBranches: branches,
  currentBranchKey: 'locnuoc365_3',
  campaignBranchKey: 'locnuoc365_3',
  campaignBranchName: 'Chi Nhánh Đại Kim',
  orderDate: '2026-12-17',
  onDateChange: vi.fn(),
  onSelectSlot: vi.fn(),
}

const openMenu = () => fireEvent.click(screen.getByTitle(/chọn hiển thị slot của chi nhánh khác/))

describe('Nút ghim chi nhánh', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mỗi chi nhánh (kể cả chi nhánh gốc) có nút Ghim; bấm Ghim không đổi chi nhánh đang xem', () => {
    const onTogglePin = vi.fn()
    const onBranchChange = vi.fn()
    render(<TelesaleSchedulePanel {...baseProps} onTogglePin={onTogglePin} onBranchChange={onBranchChange} />)
    openMenu()

    fireEvent.click(screen.getByRole('button', { name: 'Ghim Chi Nhánh Bắc Giang' }))
    expect(onTogglePin).toHaveBeenCalledWith('locnuoc365_6')
    expect(onBranchChange).not.toHaveBeenCalled()

    // Menu vẫn mở và chi nhánh gốc cũng ghim được
    fireEvent.click(screen.getByRole('button', { name: 'Ghim Chi Nhánh Đại Kim' }))
    expect(onTogglePin).toHaveBeenCalledWith('locnuoc365_3')
  })

  it('chi nhánh đã ghim hiện trạng thái đã ghim, bấm lại là bỏ ghim', () => {
    const onTogglePin = vi.fn()
    render(<TelesaleSchedulePanel {...baseProps} pinnedBranchKey="locnuoc365_6" onTogglePin={onTogglePin} />)
    openMenu()
    const unpin = screen.getByRole('button', { name: 'Bỏ ghim Chi Nhánh Bắc Giang' })
    expect(unpin).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(unpin)
    expect(onTogglePin).toHaveBeenCalledWith('locnuoc365_6')
    expect(screen.getByRole('button', { name: 'Ghim Chi nhánh Vinh' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('chi nhánh đã ghim được xếp lên đầu danh sách "Các chi nhánh khác"', () => {
    render(<TelesaleSchedulePanel {...baseProps} pinnedBranchKey="locnuoc365_9" onTogglePin={vi.fn()} />)
    openMenu()
    const others = screen.getAllByRole('button').filter((b) => /^Chi (N|n)hánh (Bắc Giang|Vinh)/.test(b.textContent || '') && !b.getAttribute('aria-label'))
    expect(others.map((b) => b.textContent)).toEqual(['Chi nhánh Vinh', 'Chi Nhánh Bắc Giang'])
  })

  it('đang xem đúng chi nhánh đã ghim: hiện biểu tượng ghim trên nút chọn', () => {
    render(
      <TelesaleSchedulePanel
        {...baseProps}
        branchName="Chi Nhánh Bắc Giang"
        branchId={6}
        currentBranchKey="locnuoc365_6"
        pinnedBranchKey="locnuoc365_6"
        onTogglePin={vi.fn()}
      />,
    )
    expect(screen.getByLabelText('Chi nhánh đã ghim')).toBeInTheDocument()
    // Không còn nhãn "Tùy chọn" vì đây là chi nhánh ghim chủ động
    expect(screen.queryByText('Tùy chọn')).toBeNull()
  })

  it('chọn chi nhánh vẫn hoạt động như cũ', () => {
    const onBranchChange = vi.fn()
    render(<TelesaleSchedulePanel {...baseProps} onTogglePin={vi.fn()} onBranchChange={onBranchChange} />)
    openMenu()
    fireEvent.click(screen.getByText('Chi nhánh Vinh'))
    expect(onBranchChange).toHaveBeenCalledWith(9, 'locnuoc365')
  })

  it('không phải admin (không truyền onTogglePin): không có nút ghim/bỏ ghim, chỉ thấy dấu ghim của admin', () => {
    render(<TelesaleSchedulePanel {...baseProps} pinnedBranchKey="locnuoc365_6" />)
    openMenu()
    expect(screen.queryByRole('button', { name: /^(Ghim|Bỏ ghim) / })).toBeNull()
    expect(screen.getByLabelText('Chi Nhánh Bắc Giang do admin ghim')).toBeInTheDocument()
    expect(screen.queryByLabelText('Chi nhánh Vinh do admin ghim')).toBeNull()
  })
})
