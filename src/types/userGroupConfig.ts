import { ErpSource } from './api'

/**
 * Nhóm CTV do Admin tạo trong module Phân quyền.
 *
 * - leaderIds: id nhân sự có phân quyền "truong_nhom" (mã tl) phụ trách nhóm, có thể nhiều người
 * - memberIds: id nhân sự có phân quyền "nhan_vien" (mã nv) thuộc nhóm
 *
 * Id là id người dùng của ERP (cùng hệ id với user_id của daily-results và nvkd_id của đơn hàng).
 * Mỗi ERP có hệ id riêng nên nhóm luôn gắn với 1 nguồn ERP (source_erp).
 *
 * QUY TẮC: mỗi nhân viên chỉ thuộc tối đa 1 nhóm; một trưởng nhóm có thể phụ trách nhiều nhóm.
 */
export interface UserGroup {
  id: string
  name: string
  type: 'ctv'
  source_erp: ErpSource
  leaderIds: string[]
  memberIds: string[]
  createdAt: string
  createdBy?: string
  updatedAt: string
  updatedBy?: string
}

export interface UserGroupsConfigFile {
  version: string
  updatedAt: string
  updatedBy?: string
  groups: UserGroup[]
}

export const defaultUserGroupsConfig: UserGroupsConfigFile = {
  version: '1.0',
  updatedAt: new Date(0).toISOString(),
  groups: [],
}

export interface UserGroupInput {
  name: string
  leaderIds: string[]
  memberIds?: string[]
}

const uniq = (ids: Array<string | number>) =>
  Array.from(new Set(ids.map((id) => String(id)).filter(Boolean)))

export const normalizeGroupName = (name: string) => name.trim().replace(/\s+/g, ' ')

export function createGroupId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `grp_${crypto.randomUUID()}`
  }
  return `grp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

/**
 * Chuẩn hóa dữ liệu đọc từ R2 (bỏ bản ghi hỏng, loại trùng id)
 */
export function normalizeUserGroupsConfig(data: any): UserGroupsConfigFile {
  const groups: UserGroup[] = Array.isArray(data?.groups)
    ? data.groups
        .filter((g: any) => g && g.id && g.name)
        .map((g: any) => ({
          id: String(g.id),
          name: normalizeGroupName(String(g.name)),
          type: 'ctv' as const,
          source_erp: (g.source_erp === 'zomzem' ? 'zomzem' : 'locnuoc365') as ErpSource,
          leaderIds: uniq(Array.isArray(g.leaderIds) ? g.leaderIds : []),
          memberIds: uniq(Array.isArray(g.memberIds) ? g.memberIds : []),
          createdAt: g.createdAt || new Date().toISOString(),
          createdBy: g.createdBy,
          updatedAt: g.updatedAt || g.createdAt || new Date().toISOString(),
          updatedBy: g.updatedBy,
        }))
    : []

  return {
    version: data?.version || defaultUserGroupsConfig.version,
    updatedAt: data?.updatedAt || defaultUserGroupsConfig.updatedAt,
    updatedBy: data?.updatedBy,
    groups,
  }
}

/**
 * Kiểm tra dữ liệu nhóm trước khi lưu. Trả về thông báo lỗi hoặc null nếu hợp lệ.
 */
export function validateGroupInput(
  input: UserGroupInput,
  groups: UserGroup[],
  erp: ErpSource,
  editingGroupId?: string,
): string | null {
  const name = normalizeGroupName(input.name)
  if (!name) return 'Vui lòng nhập tên nhóm.'
  if (name.length > 60) return 'Tên nhóm tối đa 60 ký tự.'
  if (uniq(input.leaderIds).length === 0) return 'Vui lòng chọn ít nhất 1 trưởng nhóm.'

  // QUY TẮC: một người không thể vừa là trưởng nhóm vừa là thành viên của cùng 1 nhóm
  const leaders = new Set(uniq(input.leaderIds))
  if (uniq(input.memberIds || []).some((id) => leaders.has(id))) {
    return 'Một người không thể vừa là trưởng nhóm vừa là thành viên của cùng một nhóm.'
  }

  const duplicated = groups.some(
    (g) =>
      g.source_erp === erp &&
      g.id !== editingGroupId &&
      g.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'),
  )
  if (duplicated) return `Đã có nhóm tên "${name}". Vui lòng đặt tên khác.`
  return null
}

/**
 * Gỡ các nhân viên khỏi mọi nhóm khác (cùng ERP) để đảm bảo mỗi nhân viên chỉ thuộc 1 nhóm
 */
function detachMembersFromOtherGroups(
  groups: UserGroup[],
  memberIds: string[],
  keepGroupId: string,
  erp: ErpSource,
  now: string,
  by?: string,
): UserGroup[] {
  if (memberIds.length === 0) return groups
  const moving = new Set(memberIds)
  return groups.map((g) => {
    if (g.id === keepGroupId || g.source_erp !== erp) return g
    const remaining = g.memberIds.filter((id) => !moving.has(id))
    if (remaining.length === g.memberIds.length) return g
    return { ...g, memberIds: remaining, updatedAt: now, updatedBy: by }
  })
}

export function addGroup(
  groups: UserGroup[],
  input: UserGroupInput,
  erp: ErpSource,
  by?: string,
  id: string = createGroupId(),
  now: string = new Date().toISOString(),
): UserGroup[] {
  const memberIds = uniq(input.memberIds || [])
  const group: UserGroup = {
    id,
    name: normalizeGroupName(input.name),
    type: 'ctv',
    source_erp: erp,
    leaderIds: uniq(input.leaderIds),
    memberIds,
    createdAt: now,
    createdBy: by,
    updatedAt: now,
    updatedBy: by,
  }
  return [...detachMembersFromOtherGroups(groups, memberIds, id, erp, now, by), group]
}

export function updateGroup(
  groups: UserGroup[],
  groupId: string,
  input: UserGroupInput,
  by?: string,
  now: string = new Date().toISOString(),
): UserGroup[] {
  const target = groups.find((g) => g.id === groupId)
  if (!target) throw new Error('Nhóm không còn tồn tại. Vui lòng tải lại trang.')
  const memberIds = uniq(input.memberIds ?? target.memberIds)
  const updated: UserGroup = {
    ...target,
    name: normalizeGroupName(input.name),
    leaderIds: uniq(input.leaderIds),
    memberIds,
    updatedAt: now,
    updatedBy: by,
  }
  return detachMembersFromOtherGroups(
    groups.map((g) => (g.id === groupId ? updated : g)),
    memberIds,
    groupId,
    target.source_erp,
    now,
    by,
  )
}

export function removeGroup(groups: UserGroup[], groupId: string): UserGroup[] {
  return groups.filter((g) => g.id !== groupId)
}

/**
 * Gán nhóm cho 1 người dùng từ màn "Chỉnh sửa người dùng".
 * - role 'member' (nhân viên): chỉ giữ tối đa 1 nhóm (lấy nhóm đầu tiên trong groupIds)
 * - role 'leader' (trưởng nhóm): phụ trách đúng các nhóm trong groupIds
 * Chỉ tác động tới các nhóm thuộc ERP đang làm việc.
 */
export function setUserGroups(
  groups: UserGroup[],
  userId: string | number,
  role: 'leader' | 'member',
  groupIds: string[],
  erp: ErpSource,
  by?: string,
  now: string = new Date().toISOString(),
): UserGroup[] {
  const uid = String(userId)
  const wanted = new Set(role === 'member' ? groupIds.slice(0, 1) : groupIds)
  const field = role === 'leader' ? 'leaderIds' : 'memberIds'
  const oppositeField = role === 'leader' ? 'memberIds' : 'leaderIds'

  // QUY TẮC: không gán người vào nhóm mà họ đang giữ vai trò đối lập (trưởng nhóm ↔ thành viên)
  const conflict = groups.find(
    (g) => g.source_erp === erp && wanted.has(g.id) && g[oppositeField].includes(uid),
  )
  if (conflict) {
    throw new Error(
      role === 'member'
        ? `Người này đang là trưởng nhóm của "${conflict.name}", không thể đồng thời là thành viên của nhóm này.`
        : `Người này đang là thành viên của "${conflict.name}", không thể đồng thời là trưởng nhóm của nhóm này.`,
    )
  }

  return groups.map((g) => {
    if (g.source_erp !== erp) return g
    const has = g[field].includes(uid)
    const shouldHave = wanted.has(g.id)
    if (has === shouldHave) return g
    const next = shouldHave ? [...g[field], uid] : g[field].filter((id) => id !== uid)
    return { ...g, [field]: next, updatedAt: now, updatedBy: by }
  })
}

/** Các nhóm (thuộc ERP) mà người dùng đang làm trưởng nhóm */
export function getLeaderGroups(groups: UserGroup[], userId: string | number, erp: ErpSource) {
  const uid = String(userId)
  return groups.filter((g) => g.source_erp === erp && g.leaderIds.includes(uid))
}

/** Nhóm (thuộc ERP) mà nhân viên đang là thành viên */
export function getMemberGroup(groups: UserGroup[], userId: string | number, erp: ErpSource) {
  const uid = String(userId)
  return groups.find((g) => g.source_erp === erp && g.memberIds.includes(uid)) || null
}

/**
 * Danh sách id thành viên mà một trưởng nhóm được phép xem (gộp tất cả nhóm phụ trách).
 * Dùng cho Tổng quan / Đơn hàng / Báo cáo khi Backend hỗ trợ lọc theo nhân viên.
 */
export function getVisibleMemberIds(
  groups: UserGroup[],
  leaderId: string | number,
  erp: ErpSource,
): string[] {
  return uniq(getLeaderGroups(groups, leaderId, erp).flatMap((g) => g.memberIds))
}
