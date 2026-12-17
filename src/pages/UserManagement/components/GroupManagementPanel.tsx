import React, { useMemo, useState } from 'react'
import { Crown, Loader2, Pencil, Plus, UsersRound } from 'lucide-react'
import dayjs from '../../../lib/dayjs'
import { UserGroup } from '../../../types/userGroupConfig'
import { NormalizedErpUser } from '../../../utils/normalizeErpUser'
import { GroupFormModal } from './GroupFormModal'

export interface GroupManagementPanelProps {
  groups: UserGroup[]
  isLoading: boolean
  users: NormalizedErpUser[]
  leaderCandidates: NormalizedErpUser[]
  memberCandidates: NormalizedErpUser[]
}

/**
 * Mục "Quản lý nhóm": danh sách nhóm CTV + tạo nhóm + chỉnh sửa trưởng nhóm / thành viên
 */
export const GroupManagementPanel: React.FC<GroupManagementPanelProps> = ({
  groups,
  isLoading,
  users,
  leaderCandidates,
  memberCandidates,
}) => {
  const [modal, setModal] = useState<{ mode: 'create' | 'edit'; group: UserGroup | null } | null>(null)

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users])
  const displayName = (id: string) => userById.get(id)?.name || `Nhân sự #${id}`

  const totalMembers = useMemo(
    () => new Set(groups.flatMap((g) => g.memberIds)).size,
    [groups],
  )
  const unassignedCount = useMemo(() => {
    const assigned = new Set(groups.flatMap((g) => g.memberIds))
    return memberCandidates.filter((u) => !assigned.has(u.id)).length
  }, [groups, memberCandidates])

  return (
    <div className="ug-panel">
      <div className="ug-panel-head">
        <div>
          <h2>Danh sách nhóm CTV</h2>
          <p>
            {groups.length} nhóm · {totalMembers} nhân viên đã xếp nhóm · {unassignedCount} nhân viên chưa có
            nhóm
          </p>
        </div>
        <button
          type="button"
          className="ug-btn ug-btn-primary"
          onClick={() => setModal({ mode: 'create', group: null })}
        >
          <Plus size={16} /> Tạo nhóm CTV
        </button>
      </div>

      {isLoading ? (
        <div className="ug-empty">
          <Loader2 size={28} className="animate-spin" />
          <p>Đang tải danh sách nhóm...</p>
        </div>
      ) : groups.length === 0 ? (
        <div className="ug-empty">
          <UsersRound size={34} />
          <p>
            <b>Chưa có nhóm nào</b>
          </p>
          <p>Bấm "Tạo nhóm CTV" để tạo nhóm đầu tiên và chọn trưởng nhóm.</p>
        </div>
      ) : (
        <table className="ug-table">
          <thead>
            <tr>
              <th>TÊN NHÓM</th>
              <th>TRƯỞNG NHÓM</th>
              <th>THÀNH VIÊN</th>
              <th>CẬP NHẬT</th>
              <th style={{ textAlign: 'right' }}>THAO TÁC</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.id}>
                <td>
                  <b className="ug-group-name">{g.name}</b>
                </td>
                <td>
                  <div className="ug-chips">
                    {g.leaderIds.length === 0 ? (
                      <span className="ug-chip is-warn">Chưa có trưởng nhóm</span>
                    ) : (
                      g.leaderIds.map((id) => (
                        <span key={id} className="ug-chip is-leader">
                          <Crown size={12} /> {displayName(id)}
                        </span>
                      ))
                    )}
                  </div>
                </td>
                <td>
                  {g.memberIds.length === 0 ? (
                    <span className="ug-muted">Chưa có thành viên</span>
                  ) : (
                    <div className="ug-chips" title={g.memberIds.map(displayName).join(', ')}>
                      <span className="ug-chip is-count">{g.memberIds.length} người</span>
                      {g.memberIds.slice(0, 3).map((id) => (
                        <span key={id} className="ug-chip">
                          {displayName(id)}
                        </span>
                      ))}
                      {g.memberIds.length > 3 && (
                        <span className="ug-muted">+{g.memberIds.length - 3}</span>
                      )}
                    </div>
                  )}
                </td>
                <td className="ug-muted">
                  {dayjs(g.updatedAt).format('HH:mm DD/MM/YYYY')}
                  {g.updatedBy ? <div>{g.updatedBy}</div> : null}
                </td>
                <td style={{ textAlign: 'right' }}>
                  <button
                    type="button"
                    className="ug-btn ug-btn-outline"
                    onClick={() => setModal({ mode: 'edit', group: g })}
                    aria-label={`Chỉnh sửa nhóm ${g.name}`}
                  >
                    <Pencil size={14} /> Chỉnh sửa
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <GroupFormModal
        isOpen={Boolean(modal)}
        mode={modal?.mode || 'create'}
        group={modal?.group}
        leaderCandidates={leaderCandidates}
        memberCandidates={memberCandidates}
        groups={groups}
        onClose={() => setModal(null)}
      />
    </div>
  )
}

export default GroupManagementPanel
