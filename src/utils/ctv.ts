import type { UserRolesConfigFile } from '../types/userRoleConfig'
import { LEADER_CODE, MEMBER_CODE, NormalizedErpUser } from './normalizeErpUser'

/**
 * Nhân sự được gắn tag "Sale CTV" trong module Quản lý nhân viên.
 * Cùng quy tắc với module đó: chỉ Nhân viên / Trưởng nhóm, tra theo id trước rồi tới username,
 * chưa gắn gì = Sale Công ty.
 */
export function isCtvUser(user: NormalizedErpUser, config?: UserRolesConfigFile | null): boolean {
  if (user.phanQuyenCode !== MEMBER_CODE && user.phanQuyenCode !== LEADER_CODE) return false
  const users = config?.users
  if (!users) return false
  const role =
    users[user.id]?.role_type || (user.username ? users[user.username]?.role_type : undefined)
  return role === 'sale_ctv'
}
