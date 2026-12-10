import { beforeEach, describe, expect, it, vi } from 'vitest'
import kanbanConfigService from './kanbanConfig.service'
import {
  DEFAULT_KANBAN_COLUMNS,
  isLeadDueTodayOrOverdue,
  isLeadOverdue,
  KanbanColumnDef,
  KanbanConfigFile,
  mergeWithDefaultColumns,
  resolveCustomerColumnId,
} from '../types/kanbanConfig'
import dayjs from '../lib/dayjs'

describe('KanbanConfig helpers & service Unit Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    localStorage.clear()
  })

  it('mergeWithDefaultColumns: luôn giữ đủ 4 cột mặc định và ghép thêm cột tùy chỉnh theo đúng thứ tự', () => {
    const customCols: KanbanColumnDef[] = [
      { id: 'consulting', title: 'Đang tư vấn', color: '#2575df', isDefault: true, erpStatus: 'consulting', order: 0 },
      { id: 'custom_verify', title: 'Hẹn gọi để xác minh', color: '#0284c7', isDefault: false, order: 1 },
    ]

    const merged = mergeWithDefaultColumns(customCols)
    expect(merged.some((c) => c.id === 'consulting')).toBe(true)
    expect(merged.some((c) => c.id === 'callback')).toBe(true)
    expect(merged.some((c) => c.id === 'scheduled')).toBe(true)
    expect(merged.some((c) => c.id === 'closed')).toBe(true)
    expect(merged.some((c) => c.id === 'custom_verify')).toBe(true)
    expect(merged).toHaveLength(5)
  })

  it('resolveCustomerColumnId: ưu tiên cột tùy chỉnh R2, fallback chuẩn sang care_status ERP', () => {
    const cols = mergeWithDefaultColumns([
      ...DEFAULT_KANBAN_COLUMNS,
      { id: 'custom_1', title: 'Hẹn chăm sóc định kỳ', color: '#7c3aed', isDefault: false, order: 4 },
    ])
    const assignments = {
      locnuoc365_101: {
        customer_id: 101,
        column_id: 'custom_1',
        source_erp: 'locnuoc365' as const,
        customer_name: 'Chị Hạnh',
        phone_masked: '09******12',
        updatedAt: '2026-12-09T00:00:00Z',
      },
    }

    // Khách có assignment hợp lệ -> vào đúng cột custom_1
    expect(
      resolveCustomerColumnId(
        { customer_id: 101, care_status: 'consulting', source_erp: 'locnuoc365' },
        cols,
        assignments,
        'locnuoc365',
      ),
    ).toBe('custom_1')

    // Khách không có assignment -> map theo care_status ERP
    expect(
      resolveCustomerColumnId(
        { customer_id: 202, care_status: 'scheduled', source_erp: 'locnuoc365' },
        cols,
        assignments,
        'locnuoc365',
      ),
    ).toBe('scheduled')

    expect(
      resolveCustomerColumnId(
        { customer_id: 203, care_status: 'closed', source_erp: 'zomzem' },
        cols,
        assignments,
        'zomzem',
      ),
    ).toBe('closed')
  })

  it('isLeadOverdue & isLeadDueTodayOrOverdue: phân biệt chính xác quá hạn, hôm nay, tương lai và đã chốt', () => {
    const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD HH:mm:ss')
    const laterToday = dayjs().endOf('day').subtract(1, 'minute').format('YYYY-MM-DD HH:mm:ss')
    const nextWeek = dayjs().add(7, 'day').format('YYYY-MM-DD HH:mm:ss')

    expect(isLeadOverdue(yesterday, 'consulting')).toBe(true)
    expect(isLeadOverdue(yesterday, 'closed')).toBe(false)
    expect(isLeadOverdue(nextWeek, 'consulting')).toBe(false)

    expect(isLeadDueTodayOrOverdue(yesterday, 'consulting')).toBe(true)
    expect(isLeadDueTodayOrOverdue(laterToday, 'consulting')).toBe(true)
    expect(isLeadDueTodayOrOverdue(nextWeek, 'consulting')).toBe(false)
    expect(isLeadDueTodayOrOverdue(laterToday, 'closed')).toBe(false)
  })

  it('saveColumns: khi xóa 1 cột tùy chỉnh tự động dọn ánh xạ của cột đó và giữ các ánh xạ khác', async () => {
    const existing: KanbanConfigFile = {
      version: '1.0',
      updatedAt: '2026-12-09T00:00:00Z',
      columns: [
        ...DEFAULT_KANBAN_COLUMNS,
        { id: 'custom_keep', title: 'Giữ lại', color: '#0bad79', isDefault: false, order: 4 },
        { id: 'custom_del', title: 'Cần xóa', color: '#e11d48', isDefault: false, order: 5 },
      ],
      assignments: {
        locnuoc365_1: {
          customer_id: 1,
          column_id: 'custom_keep',
          source_erp: 'locnuoc365',
          customer_name: 'Khách 1',
          phone_masked: '09******01',
          updatedAt: '2026-12-09T00:00:00Z',
        },
        locnuoc365_2: {
          customer_id: 2,
          column_id: 'custom_del',
          source_erp: 'locnuoc365',
          customer_name: 'Khách 2',
          phone_masked: '09******02',
          updatedAt: '2026-12-09T00:00:00Z',
        },
      },
    }

    vi.spyOn(kanbanConfigService, 'getLatestConfigFromStorage').mockResolvedValueOnce(existing)
    const saveSpy = vi
      .spyOn(kanbanConfigService, 'saveConfig')
      .mockImplementation(async (cfg) => cfg)

    const nextCols = existing.columns.filter((c) => c.id !== 'custom_del')
    const saved = await kanbanConfigService.saveColumns(nextCols, 'admin')

    expect(saveSpy).toHaveBeenCalledTimes(1)
    expect(saved.assignments['locnuoc365_1']).toBeDefined()
    expect(saved.assignments['locnuoc365_2']).toBeUndefined()
  })

  it('assignCustomer: lưu ánh xạ khách hàng theo compound key source_erp_customer_id', async () => {
    vi.spyOn(kanbanConfigService, 'getLatestConfigFromStorage').mockResolvedValueOnce({
      version: '1.0',
      updatedAt: '2026-12-09T00:00:00Z',
      columns: DEFAULT_KANBAN_COLUMNS,
      assignments: {},
    })
    vi.spyOn(kanbanConfigService, 'saveConfig').mockImplementation(async (cfg) => cfg)

    const res = await kanbanConfigService.assignCustomer(
      {
        customer_id: 555,
        column_id: 'custom_verify',
        source_erp: 'zomzem',
        customer_name: 'Anh Dũng',
        phone_masked: '09******55',
        note: 'Gửi thông tin qua Zalo',
      },
      'sale_01',
    )

    expect(res.assignments['zomzem_555']).toBeDefined()
    expect(res.assignments['zomzem_555'].column_id).toBe('custom_verify')
    expect(res.assignments['zomzem_555'].note).toBe('Gửi thông tin qua Zalo')
  })
})
