import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({ getCustomers: vi.fn() }))
vi.mock('../services/customer.service', () => ({ default: svc, customerService: svc }))

import { fetchScopedCustomers } from './useCustomers'

const cust = (id: number, next?: string) => ({
  customer_id: id, customer_code: `K${id}`, customer_name: `KH ${id}`, phone_masked: '09******00',
  customer_status: 'potential' as const, next_care_at: next,
})

describe('fetchScopedCustomers', () => {
  beforeEach(() => vi.clearAllMocks())

  it('all: không gửi user_id', async () => {
    svc.getCustomers.mockResolvedValue({ items: [], total: 0 })
    await fetchScopedCustomers({ page: 1, page_size: 12 }, { mode: 'all' })
    expect(svc.getCustomers).toHaveBeenCalledTimes(1)
    expect(svc.getCustomers.mock.calls[0][0].user_id).toBeUndefined()
  })

  it('user: gửi user_id của nhân sự được chọn', async () => {
    svc.getCustomers.mockResolvedValue({ items: [cust(1)], total: 1 })
    await fetchScopedCustomers({ page: 1, page_size: 12 }, { mode: 'user', userId: 42 })
    expect(svc.getCustomers).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42, page_size: 12 }))
  })

  it('members: gọi từng thành viên và gộp, chỉ thành viên trong nhóm', async () => {
    svc.getCustomers.mockImplementation(async (p: any) =>
      p.user_id === 11
        ? { items: [cust(1, '2026-12-20 08:00:00')], total: 5 }
        : { items: [cust(2, '2026-12-19 08:00:00')], total: 7 },
    )
    const res: any = await fetchScopedCustomers({ page: 1, page_size: 12 }, { mode: 'members', userIds: [11, 12] })
    expect(svc.getCustomers.mock.calls.map(([p]) => p.user_id).sort()).toEqual([11, 12])
    expect(res.items.map((c: any) => c.customer_id)).toEqual([2, 1])
    expect(res.total).toBe(12)
    expect(res.skippedMembers).toBe(0)
  })

  it('members: 1 thành viên bị ERP từ chối (403) thì vẫn hiện số còn lại', async () => {
    svc.getCustomers.mockImplementation(async (p: any) => {
      if (p.user_id === 12) throw { response: { status: 403 } }
      return { items: [cust(1)], total: 1 }
    })
    const res: any = await fetchScopedCustomers({ page_size: 12 }, { mode: 'members', userIds: [11, 12] })
    expect(res.items).toHaveLength(1)
    expect(res.skippedMembers).toBe(1)
  })

  it('members: tất cả đều lỗi thì báo lỗi để giao diện cảnh báo', async () => {
    svc.getCustomers.mockRejectedValue({ response: { status: 403 } })
    await expect(
      fetchScopedCustomers({ page_size: 12 }, { mode: 'members', userIds: [11, 12] }),
    ).rejects.toMatchObject({ response: { status: 403 } })
  })
})
