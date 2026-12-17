// Bảng ánh xạ mã phân quyền sang tên chức danh nghiệp vụ
export const PHAN_QUYEN_LABEL_MAP: Record<string, string> = {
  gd: 'Giám đốc',
  tp: 'Trưởng phòng',
  tl: 'Trưởng nhóm',
  tt: 'Tổ trưởng',
  nv: 'Nhân viên',
  admin: 'Quản trị viên',
}

/** Mã phân quyền "truong_nhom" sau chuẩn hóa */
export const LEADER_CODE = 'tl'
/** Mã phân quyền "nhan_vien" sau chuẩn hóa */
export const MEMBER_CODE = 'nv'

export interface NormalizedErpUser {
  id: string
  username: string
  accountDisplay: string
  name: string
  chucVu: string
  phanQuyenCode: string
  department: string
  surname: string
  avatar: string | null
  phone: string
  email?: string
  operatingCode?: string
  raw: any
}


/**
 * Chuẩn hóa 1 bản ghi nhân sự từ API 05 (get-user-lists) của ERP
 */
export function normalizeErpUser(u: any): NormalizedErpUser {
  // 1. Họ và tên: ERP trả về first_name và last_name
  const fullName = (
    [u.last_name, u.first_name].filter(Boolean).join(' ').trim() ||
    u.first_name ||
    u.full_name ||
    u.name ||
    (u.surname ? `NV ${u.surname}` : `Nhân viên #${u.id}`)
  ).trim()

  // 2. Chức vụ & Cấp bậc: Chuẩn hóa các mã phân quyền gd, tp, tl, tt, nv
  let pqCode = String(u.phan_quyen || '').toLowerCase().trim()
  if (pqCode === 'nhan_vien' || pqCode === 'nhanvien') pqCode = 'nv'
  if (pqCode === 'giam_doc' || pqCode === 'giamdoc') pqCode = 'gd'
  if (pqCode === 'truong_phong' || pqCode === 'truongphong') pqCode = 'tp'
  if (pqCode === 'truong_nhom' || pqCode === 'truongnhom') pqCode = 'tl'
  if (pqCode === 'to_truong' || pqCode === 'totruong') pqCode = 'tt'

  const chucVu =
    (pqCode && PHAN_QUYEN_LABEL_MAP[pqCode] ? PHAN_QUYEN_LABEL_MAP[pqCode] : '') ||
    u.chuc_vu ||
    u.role_name ||
    u.role ||
    'Nhân viên'

  // 3. Phòng ban: TUYỆT ĐỐI KHÔNG TỰ Ý GÁN GHÉP - Chỉ lấy khi BE trả về tên phòng ban cụ thể
  const department = (u.department_name || u.department || '').trim()

  // 4. Số điện thoại & Tài khoản đăng nhập (Không hiển thị máy nhánh)
  let phone = u.contact_number || u.phone || u.contactNumber || u.telephone || ''
  if (!phone && u.email && /^0\d{9}@/.test(u.email)) {
    phone = u.email.split('@')[0]
  }
  const username = String(phone || u.username || u.id || '')
  const accountDisplay =
    phone ||
    u.username ||
    (u.email && !u.email.includes('placeholder') ? u.email : '') ||
    `#${u.id}`

  return {
    id: String(u.id ?? ''),
    username,
    accountDisplay,
    name: fullName,
    chucVu,
    phanQuyenCode: pqCode || 'nv',
    department,
    surname: u.surname || '',
    avatar: u.avatar || u.avatar_url || null,
    phone,
    email: u.email,
    operatingCode: u.operating_code,
    raw: u,
  }
}

export function normalizeErpUsers(list: unknown): NormalizedErpUser[] {
  if (!Array.isArray(list)) return []
  return list.map(normalizeErpUser)
}
