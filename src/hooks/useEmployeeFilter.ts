import { useMemo, useState } from 'react'
import { useAuthStore } from '../store/useAuthStore'
import { determinePhanQuyen } from '../services/auth.service'
import { useUserLists } from './useAuth'
import { useUserGroups } from './useUserGroups'
import { normalizeErpUsers } from '../utils/normalizeErpUser'
import { getVisibleMemberIds } from '../types/userGroupConfig'
import type { UserScope } from '../utils/customerScope'
import type { EmployeeOption } from '../components/common/EmployeeFilter'

/**
 * Bộ lọc nhân sự dùng chung (Tổng quan, Khách tiềm năng):
 *  - nhân viên: không có bộ lọc
 *  - admin: chọn "tất cả", "của tôi" hoặc từng nhân sự (theo adminUserFilter)
 *  - trưởng nhóm: chỉ thành viên trong nhóm CTV của mình
 */
export function useEmployeeFilter() {
  const me = useAuthStore((s) => s.user)
  const activeErp = useAuthStore((s) => s.activeErp)
  const phanQuyen = determinePhanQuyen(me)
  const isAdmin = phanQuyen === 'admin'
  const isLeader = phanQuyen === 'truong_nhom'
  const canFilter = isAdmin || isLeader
  const myId = me?.id !== undefined ? String(me.id) : ''

  const { data: rawUsers } = useUserLists()
  const { groups } = useUserGroups()
  const [selectedRaw, setSelected] = useState<string>('all')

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

  // Trưởng nhóm chưa có thành viên thì không có gì để cộng dồn → mặc định xem của chính mình
  const noGroupMembers = isLeader && leaderMemberIds.length === 0
  const selected = !canFilter ? 'self' : selectedRaw === 'all' && noGroupMembers ? 'self' : selectedRaw

  const allLabel = isAdmin ? 'Tất cả nhân viên' : 'Tất cả thành viên nhóm'
  const subjectName = useMemo(() => {
    if (!canFilter) return ''
    if (selected === 'all') return allLabel
    if (selected === 'self') return 'Của tôi'
    return options.find((o) => o.id === selected)?.name || `Nhân sự #${selected}`
  }, [canFilter, selected, allLabel, options])

  // Phạm vi gửi lên ERP: người thường & admin "tất cả" → không user_id (ERP tự theo quyền);
  // trưởng nhóm "tất cả" → gọi từng thành viên trong nhóm; chọn 1 người → user_id của người đó
  const userScope: UserScope = useMemo(() => {
    if (!canFilter) return { mode: 'all' }
    if (selected === 'all') {
      return isAdmin
        ? { mode: 'all' }
        : { mode: 'members', userIds: leaderMemberIds.map(Number).filter((n) => Number.isFinite(n)) }
    }
    return { mode: 'user', userId: Number(selected === 'self' ? myId : selected) }
  }, [canFilter, selected, isAdmin, leaderMemberIds, myId])

  return {
    userScope,
    canFilter,
    isAdmin,
    isLeader,
    myId,
    options,
    selected,
    setSelected,
    subjectName,
    allLabel,
    leaderMemberIds,
    noGroupMembers,
  }
}
