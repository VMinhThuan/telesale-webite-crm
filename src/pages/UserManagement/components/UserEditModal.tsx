import React, { useMemo, useState } from 'react'
import { AlertCircle, Info, Loader2, Save } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'
import { useSetUserGroupsMutation } from '../../../hooks/useUserGroups'
import { UserGroup } from '../../../types/userGroupConfig'
import { LEADER_CODE, MEMBER_CODE, NormalizedErpUser } from '../../../utils/normalizeErpUser'

export interface UserEditModalProps {
  user: NormalizedErpUser | null
  groups: UserGroup[]
  onClose: () => void
}

/**
 * Chỉnh sửa người dùng: gán nhóm (danh sách nhóm do Admin tạo trước đó)
 * - Nhân viên: chọn 1 nhóm (hoặc "Không thuộc nhóm")
 * - Trưởng nhóm: chọn các nhóm phụ trách (nhiều nhóm)
 * - Chức vụ khác: không áp dụng
 *
 * Lưu ý: render kèm key={user.id} để form khởi tạo lại khi đổi người dùng.
 */
export const UserEditModal: React.FC<UserEditModalProps> = ({ user, groups, onClose }) => {
  const setUserGroupsMutation = useSetUserGroupsMutation()

  const role: 'leader' | 'member' | null =
    user?.phanQuyenCode === LEADER_CODE ? 'leader' : user?.phanQuyenCode === MEMBER_CODE ? 'member' : null

  const currentGroupIds = useMemo(() => {
    if (!user || !role) return []
    const field = role === 'leader' ? 'leaderIds' : 'memberIds'
    return groups.filter((g) => g[field].includes(user.id)).map((g) => g.id)
  }, [groups, user, role])

  // Component được tạo mới (key = id người dùng) mỗi lần mở nên chỉ cần khởi tạo 1 lần
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>(currentGroupIds)
  const [error, setError] = useState('')

  const hasChanges =
    selectedGroupIds.length !== currentGroupIds.length ||
    selectedGroupIds.some((id) => !currentGroupIds.includes(id))

  const handleSave = async () => {
    if (!user || !role) return
    if (!hasChanges) {
      onClose()
      return
    }
    try {
      await setUserGroupsMutation.mutateAsync({
        userId: user.id,
        userName: user.name,
        role,
        groupIds: selectedGroupIds,
      })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Không thể lưu nhóm cho người dùng.')
    }
  }

  const isPending = setUserGroupsMutation.isPending

  return (
    <Modal
      isOpen={Boolean(user)}
      onClose={isPending ? () => undefined : onClose}
      eyebrow="Chỉnh sửa người dùng"
      title={user?.name}
      size="md"
      footer={
        <>
          <button type="button" className="ug-btn ug-btn-ghost" onClick={onClose} disabled={isPending}>
            Hủy
          </button>
          <button
            type="button"
            className="ug-btn ug-btn-primary"
            onClick={handleSave}
            disabled={isPending || !role}
          >
            {isPending ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />}
            Lưu
          </button>
        </>
      }
    >
      {user && (
        <div className="ug-form">
          <div className="ug-info-grid">
            <div>
              <small>Tài khoản (SĐT)</small>
              <b>{user.accountDisplay || user.username}</b>
            </div>
            <div>
              <small>Chức vụ</small>
              <b>{user.chucVu}</b>
            </div>
            <div>
              <small>Mã nhân viên</small>
              <b>{user.surname || `#${user.id}`}</b>
            </div>
          </div>

          {role === null ? (
            <div className="ug-note">
              <Info size={15} />
              Chỉ xếp nhóm cho nhân sự có phân quyền <b>Trưởng nhóm</b> hoặc <b>Nhân viên</b>.
            </div>
          ) : groups.length === 0 ? (
            <div className="ug-note">
              <Info size={15} />
              Chưa có nhóm nào. Vào mục <b>Quản lý nhóm</b> để tạo nhóm CTV trước.
            </div>
          ) : role === 'member' ? (
            <label className="ug-field">
              <span>Nhóm</span>
              <select
                value={selectedGroupIds[0] || ''}
                onChange={(e) => setSelectedGroupIds(e.target.value ? [e.target.value] : [])}
              >
                <option value="">-- Không thuộc nhóm nào --</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g.memberIds.length} thành viên)
                  </option>
                ))}
              </select>
              <small>Mỗi nhân viên chỉ thuộc 1 nhóm. Chọn nhóm khác sẽ chuyển nhân viên sang nhóm đó.</small>
            </label>
          ) : (
            <div className="ug-field">
              <span>Nhóm phụ trách (Trưởng nhóm)</span>
              <div className="ug-check-list" role="group" aria-label="Nhóm phụ trách">
                {groups.map((g) => {
                  const checked = selectedGroupIds.includes(g.id)
                  return (
                    <label key={g.id} className={`ug-picker-item ${checked ? 'is-selected' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedGroupIds((prev) =>
                            checked ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                          )
                        }
                      />
                      <span className="ug-picker-text">
                        <b>{g.name}</b>
                        <small>
                          {g.memberIds.length} thành viên · {g.leaderIds.length} trưởng nhóm
                        </small>
                      </span>
                    </label>
                  )
                })}
              </div>
              <small>Một trưởng nhóm có thể phụ trách nhiều nhóm.</small>
            </div>
          )}

          {error && (
            <div className="ug-error" role="alert">
              <AlertCircle size={15} /> {error}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}

export default UserEditModal
