import { beforeEach, describe, expect, it, vi } from 'vitest'

const svc = vi.hoisted(() => ({ getOrders: vi.fn() }))
vi.mock('../services/order.service', () => ({ default: svc, orderService: svc }))

import { fetchScopedOrders } from './useOrders'

const ord = (id: number, time: string) => ({
  order_id: id, ngay_hen_khach: '2026-12-17', gio_hen_khach: time, source_erp: 'locnuoc365',
})

describe('fetchScopedOrders', () => {
  beforeEach(() => vi.clearAllMocks())

  it('all: không gửi user_id', async () => {
    svc.getOrders.mockResolvedValue({ items: [], total: 0 })
    await fetchScopedOrders({ page: 1, page_size: 10 }, { mode: 'all' })
    expect(svc.getOrders.mock.calls[0][0].user_id).toBeUndefined()
  })

  it('user: gửi user_id và giữ nguyên phân trang của máy chủ', async () => {
    svc.getOrders.mockResolvedValue({ items: [], total: 0 })
    await fetchScopedOrders({ page: 3, page_size: 10 }, { mode: 'user', userId: 42 })
    expect(svc.getOrders).toHaveBeenCalledWith(expect.objectContaining({ user_id: 42, page: 3, page_size: 10 }))
  })

  it('members: mỗi thành viên tải từ đầu tới hết trang đang xem rồi gộp, chỉ thành viên trong nhóm', async () => {
    svc.getOrders.mockImplementation(async (p: any) =>
      p.user_id === 11
        ? { items: [ord(1, '10:00'), ord(2, '12:00')], total: 30 }
        : { items: [ord(3, '09:00')], total: 12 },
    )
    const res: any = await fetchScopedOrders({ page: 2, page_size: 2 }, { mode: 'members', userIds: [11, 12] })
    expect(svc.getOrders.mock.calls.map(([p]) => [p.user_id, p.page, p.page_size]).sort()).toEqual([
      [11, 1, 4],
      [12, 1, 4],
    ])
    // gộp: 3(09:00) 1(10:00) 2(12:00) → trang 2 (size 2) = [2]
    expect(res.items.map((o: any) => o.order_id)).toEqual([2])
    expect(res.total).toBe(42)
  })

  it('members: 1 thành viên bị 403 thì vẫn hiện số còn lại; tất cả bị 403 thì báo lỗi', async () => {
    svc.getOrders.mockImplementation(async (p: any) => {
      if (p.user_id === 12) throw { response: { status: 403 } }
      return { items: [ord(1, '10:00')], total: 1 }
    })
    const res: any = await fetchScopedOrders({ page: 1, page_size: 10 }, { mode: 'members', userIds: [11, 12] })
    expect(res.items).toHaveLength(1)
    expect(res.skippedMembers).toBe(1)

    svc.getOrders.mockRejectedValue({ response: { status: 403 } })
    await expect(
      fetchScopedOrders({ page: 1, page_size: 10 }, { mode: 'members', userIds: [11, 12] }),
    ).rejects.toMatchObject({ response: { status: 403 } })
  })
})
