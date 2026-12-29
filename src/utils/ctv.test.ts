import { describe, expect, it } from 'vitest'
import { createLimiter } from './concurrency'
import { isCtvUser } from './ctv'
import { normalizeErpUser } from './normalizeErpUser'

const config = (users: any) => ({ version: '1', updatedAt: '', users })

describe('isCtvUser', () => {
  const u = normalizeErpUser({ id: 5, first_name: 'A', phan_quyen: 'nv', contact_number: '0900000000' })
  it('tra theo id trước, rồi tới username; chưa gắn = không phải CTV', () => {
    expect(isCtvUser(u, config({ 5: { role_type: 'sale_ctv' } }))).toBe(true)
    expect(isCtvUser(u, config({ '0900000000': { role_type: 'sale_ctv' } }))).toBe(true)
    expect(isCtvUser(u, config({ 5: { role_type: 'sale_congty' }, '0900000000': { role_type: 'sale_ctv' } }))).toBe(false)
    expect(isCtvUser(u, config({}))).toBe(false)
    expect(isCtvUser(u, null)).toBe(false)
  })
  it('chỉ tính người có hiện trong Quản lý nhân viên (nv, tl)', () => {
    const boss = normalizeErpUser({ id: 6, first_name: 'B', phan_quyen: 'tp' })
    expect(isCtvUser(boss, config({ 6: { role_type: 'sale_ctv' } }))).toBe(false)
  })
})

describe('createLimiter', () => {
  it('không chạy quá giới hạn, vẫn hoàn thành đủ kể cả khi có việc lỗi', async () => {
    const run = createLimiter(3)
    let active = 0
    let peak = 0
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        run(async () => {
          peak = Math.max(peak, ++active)
          await new Promise((r) => setTimeout(r, 1))
          active--
          if (i === 4) throw new Error('x')
          return i
        }),
      ),
    )
    expect(peak).toBe(3)
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(11)
  })
})
