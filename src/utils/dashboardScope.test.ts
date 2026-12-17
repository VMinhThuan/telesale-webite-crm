import { describe, expect, it } from 'vitest'
import { DailyResultDto } from '../types/api'
import { filterRowsByIds, scopeKey, sumDailyResults } from './dashboardScope'

const row = (id: number, extra: Partial<DailyResultDto> = {}): DailyResultDto => ({
  user_id: id,
  user_name: `NV ${id}`,
  tong_total_call: 10,
  tong_call_answer: 4,
  tong_giu_lai_cs: 1,
  tong_hen_goi_lai: 2,
  tong_da_chot: 3,
  tong_don_tra_ve: 1,
  tong_don_da_xac_nhan: 2,
  tong_tg_dam_thoai: 30,
  ...extra,
})

describe('sumDailyResults', () => {
  it('cộng các trường số lượng của nhiều nhân sự', () => {
    const sum = sumDailyResults([row(1), row(2, { tong_total_call: 25, don_phat_sinh: 5 }), row(3, { don_phat_sinh: 2 })])!
    expect(sum.tong_total_call).toBe(45)
    expect(sum.tong_call_answer).toBe(12)
    expect(sum.tong_tg_dam_thoai).toBe(90)
    expect(sum.don_phat_sinh).toBe(7)
    expect(sum.user_name).toBe('Tổng 3 nhân sự')
  })
  it('trường không dòng nào báo thì để trống (để giao diện dùng giá trị dự phòng)', () => {
    const sum = sumDailyResults([row(1), row(2)])!
    expect(sum.don_phat_sinh).toBeUndefined()
    expect(sum.thoi_gian_lam_viec).toBeUndefined()
  })
  it('tỷ lệ chốt lấy trung bình các dòng có báo', () => {
    const sum = sumDailyResults([
      row(1, { ti_le_chot_kh_lanh: 10 }),
      row(2, { ti_le_chot_kh_lanh: 20 }),
      row(3),
    ])!
    expect(sum.ti_le_chot_kh_lanh).toBe(15)
  })
  it('không có dòng nào → null', () => {
    expect(sumDailyResults([])).toBeNull()
  })
})

describe('filterRowsByIds / scopeKey', () => {
  const rows = [row(1), row(2), row(3)]
  it('null = giữ tất cả; mảng id = chỉ các nhân sự đó (so khớp theo chuỗi)', () => {
    expect(filterRowsByIds(rows, null)).toHaveLength(3)
    expect(filterRowsByIds(rows, ['2', '3']).map((r) => r.user_id)).toEqual([2, 3])
    expect(filterRowsByIds(rows, [])).toEqual([])
  })
  it('khóa truy vấn khác nhau theo phạm vi, không phụ thuộc thứ tự id', () => {
    expect(scopeKey({ mode: 'self' })).toBe('self')
    expect(scopeKey({ mode: 'user', userId: 5 })).toBe('user:5')
    expect(scopeKey({ mode: 'sum', allowedIds: null })).toBe('sum:all')
    expect(scopeKey({ mode: 'sum', allowedIds: ['3', '1'] })).toBe(scopeKey({ mode: 'sum', allowedIds: ['1', '3'] }))
  })
})
