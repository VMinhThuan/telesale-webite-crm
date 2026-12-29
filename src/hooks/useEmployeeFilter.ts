import { useMemo, useState } from 'react'
import { useAuthStore } from '../store/useAuthStore'
import { determinePhanQuyen } from '../services/auth.service'
import { useUserLists } from './useAuth'
import { useUserGroups } from './useUserGroups'
import { useUserRolesConfig } from './useUserRoleConfig'
import { isCtvUser } from '../utils/ctv'
import { normalizeErpUsers } from '../utils/normalizeErpUser'
import { getVisibleMemberIds } from '../types/userGroupConfig'
import type { UserScope } from '../utils/customerScope'
import type { EmployeeOption } from '../components/common/EmployeeFilter'

export const CTV_LABEL = 'Tất cả Cộng Tác Viên'

/**
 * Bộ lọc nhân sự dùng chung (Tổng quan, Khách tiềm năng, Đơn hàng, Báo cáo):
 *  - nhân viên: không có bộ lọc
 *  - admin: chọn "tất cả", "của tôi" hoặc từng nhân sự (theo adminUserFilter)
 *  - trưởng nhóm: chỉ thành viên trong nhóm CTV của mình
 *
 * Mỗi quyền đều có 2 phần: toàn bộ ('all') và Cộng Tác Viên ('ctv' = người gắn tag Sale CTV,
 * với trưởng nhóm là CTV trong nhóm mình). `defaultValue` là phần mở sẵn khi vào trang.
 */
export function useEmployeeFilter({ defaultValue = 'all' }: { defaultValue?: 'all' | 'ctv' } = {}) {
  const me = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const phanQuyen = determinePhanQuyen(me)
  const isAdmin = phanQuyen === 'admin'
  const isLeader = phanQuyen === 'truong_nhom'
  const canFilter = isAdmin || isLeader
  const myId = me?.id !== undefined ? String(me.id) : ''

  const { data: rawUsers, isLoading: isLoadingUsers } = useUserLists()
  const { data: roleConfig, isLoading: isLoadingRoles } = useUserRolesConfig()
  const { groups } = useUserGroups()
  const [selectedRaw, setSelected] = useState<string>(defaultValue)

  const allUsers = useMemo(() => normalizeErpUsers(rawUsers), [rawUsers])
  const leaderMemberIds = useMemo(
    () => (isLeader && myId ? getVisibleMemberIds(groups, myId, activeErp).filter((id) => id !== myId) : []),
    [isLeader, myId, groups, activeErp],
  )

  const options: EmployeeOption[] = useMemo(() => {
    const pool = isAdmin
      ? allUsers.filter((u) => u.id !== myId)
      : allUsers.filter((u) => leaderMemberIds.includes(u.id))
    const known = new Set(pool.map((u) => u.id))
    const list: EmployeeOption[] = pool.map((u) => ({ id: u.id, name: u.name, sub: u.chucVu }))
    // Thành viên nhóm chưa có trong danh bạ ERP vẫn hiện (để trưởng nhóm biết)
    if (isLeader) {
      leaderMemberIds.filter((id) => !known.has(id)).forEach((id) => list.push({ id, name: `Nhân sự #${id}` }))
    }
    return list.sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [isAdmin, isLeader, allUsers, myId, leaderMemberIds])

  const ctvOptions: EmployeeOption[] = useMemo(() => {
    const members = new Set(leaderMemberIds)
    return allUsers
      .filter((u) => (isAdmin || members.has(u.id)) && isCtvUser(u, roleConfig))
      .map((u) => ({ id: u.id, name: u.name, sub: u.chucVu }))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [allUsers, isAdmin, leaderMemberIds, roleConfig])
  const ctvIds = useMemo(() => ctvOptions.map((o) => o.id), [ctvOptions])
  // Đã tải xong mà không ai có tag thì quay về "tất cả" thay vì hiện trang trống
  const noCtv = !isLoadingUsers && !isLoadingRoles && ctvIds.length === 0

  // Trưởng nhóm chưa có thành viên thì không có gì để cộng dồn → mặc định xem của chính mình
  const noGroupMembers = isLeader && leaderMemberIds.length === 0
  const isWholeSet = selectedRaw === 'all' || selectedRaw === 'ctv'
  const selected = !canFilter
    ? 'self'
    : isWholeSet && noGroupMembers
      ? 'self'
      : selectedRaw === 'ctv' && noCtv
        ? 'all'
        : selectedRaw

  const allLabel = isAdmin ? 'Tất cả nhân viên' : 'Tất cả thành viên nhóm'
  const subjectName = useMemo(() => {
    if (!canFilter) return ''
    if (selected === 'all') return allLabel
    if (selected === 'ctv') return CTV_LABEL
    if (selected === 'self') return 'Của tôi'
    return [...options, ...ctvOptions].find((o) => o.id === selected)?.name || `Nhân sự #${selected}`
  }, [canFilter, selected, allLabel, options, ctvOptions])

  // Phạm vi gửi lên ERP: người thường & admin "tất cả" → không user_id (ERP tự theo quyền);
  // trưởng nhóm "tất cả" → gọi từng thành viên trong nhóm; chọn 1 người → user_id của người đó
  const userScope: UserScope = useMemo(() => {
    if (!canFilter) return { mode: 'all' }
    if (selected === 'all') {
      return isAdmin
        ? { mode: 'all' }
        : { mode: 'members', userIds: leaderMemberIds.map(Number).filter((n) => Number.isFinite(n)) }
    }
    if (selected === 'ctv') {
      return {
        mode: isAdmin ? 'among' : 'members',
        userIds: ctvIds.map(Number).filter((n) => Number.isFinite(n)),
      }
    }
    return { mode: 'user', userId: Number(selected === 'self' ? myId : selected) }
  }, [canFilter, selected, isAdmin, leaderMemberIds, ctvIds, myId])

  return {
    userScope,
    canFilter,
    isAdmin,
    isLeader,
    myId,
    options,
    ctvOptions,
    ctvIds,
    selected,
    setSelected,
    subjectName,
    allLabel,
    leaderMemberIds,
    noGroupMembers,
  }
}
