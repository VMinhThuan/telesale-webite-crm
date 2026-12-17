import { DailyResultDto } from '../types/api'

/**
 * Phạm vi số liệu của trang Tổng quan:
 *  - self: người dùng thường, API tự trả đúng dòng của chính họ
 *  - user: 1 nhân sự cụ thể (gửi user_id; ERP trả 403 nếu ngoài phạm vi xem)
 *  - sum: cộng dồn nhiều nhân sự. allowedIds = null → mọi dòng ERP trả về (admin);
 *         mảng id → chỉ cộng các nhân sự đó (trưởng nhóm: thành viên trong nhóm)
 */
export type DashboardScope =
  | { mode: 'self' }
  | { mode: 'user'; userId: number }
  | { mode: 'sum'; allowedIds: string[] | null }

export function scopeKey(scope: DashboardScope): string {
  switch (scope.mode) {
    case 'self':
      return 'self'
    case 'user':
      return `user:${scope.userId}`
    case 'sum':
      return `sum:${scope.allowedIds ? [...scope.allowedIds].sort().join(',') : 'all'}`
  }
}

export function filterRowsByIds<T extends { user_id: number | string }>(
  rows: T[],
  allowedIds: string[] | null,
): T[] {
  if (!allowedIds) return rows
  const allowed = new Set(allowedIds.map(String))
  return rows.filter((r) => allowed.has(String(r.user_id)))
}

const SUM_FIELDS = [
  'tong_total_call',
  'tong_call_answer',
  'tong_giu_lai_cs',
  'tong_hen_goi_lai',
  'tong_da_chot',
  'tong_don_tra_ve',
  'tong_don_da_xac_nhan',
  'tong_tg_dam_thoai',
  'tong_kh_tiem_nang',
  'doanh_so',
  'don_phat_sinh',
  'thoi_gian_lam_viec',
] as const

const AVG_FIELDS = ['ti_le_chot_kh_lanh', 'ti_le_chot_kh_tiem_nang'] as const

/**
 * Cộng dồn nhiều dòng daily-results (mỗi dòng 1 nhân viên) thành 1 dòng tổng.
 * - Các trường số lượng được cộng.
 * - Tỷ lệ chốt không cộng được: lấy trung bình các dòng có báo tỷ lệ.
 * - Trường nào không dòng nào có thì để undefined (để giao diện dùng giá trị dự phòng).
 */
export function sumDailyResults(rows: DailyResultDto[]): DailyResultDto | null {
  if (rows.length === 0) return null
  const out: Record<string, number | string | undefined> = {
    user_id: 0,
    user_name: `Tổng ${rows.length} nhân sự`,
  }
  SUM_FIELDS.forEach((f) => {
    const present = rows.filter((r) => typeof (r as any)[f] === 'number')
    out[f] = present.length ? present.reduce((s, r) => s + ((r as any)[f] as number), 0) : undefined
  })
  AVG_FIELDS.forEach((f) => {
    const present = rows.filter((r) => typeof (r as any)[f] === 'number')
    out[f] = present.length
      ? Math.round((present.reduce((s, r) => s + ((r as any)[f] as number), 0) / present.length) * 10) / 10
      : undefined
  })
  // Các trường bắt buộc của DTO luôn là số
  SUM_FIELDS.slice(0, 8).forEach((f) => {
    out[f] = (out[f] as number | undefined) ?? 0
  })
  return out as unknown as DailyResultDto
}
