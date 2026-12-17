import React, { useEffect, useMemo, useState } from 'react'
import { AlertCircle, Loader2, Save, Trash2 } from 'lucide-react'
import { Modal } from '../../../components/ui/Modal'
import {
  useCreateUserGroupMutation,
  useDeleteUserGroupMutation,
  useUpdateUserGroupMutation,
} from '../../../hooks/useUserGroups'
import { useAuthStore } from '../../../store/useAuthStore'
import { UserGroup, validateGroupInput } from '../../../types/userGroupConfig'
import { NormalizedErpUser, normalizeErpUser } from '../../../utils/normalizeErpUser'
import { UserPickerList } from './UserPickerList'

export interface GroupFormModalProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  group?: UserGroup | null
  /** Toàn bộ nhân sự có thể làm trưởng nhóm (kể cả phân quyền Nhân viên) */
  leaderCandidates: NormalizedErpUser[]
  /** Nhân sự có phân quyền nhan_vien */
  memberCandidates: NormalizedErpUser[]
  /** Tất cả nhóm của ERP hiện tại (để kiểm tra trùng tên & gợi ý nhóm hiện tại của nhân viên) */
  groups: UserGroup[]
  onClose: () => void
}

/**
 * Bổ sung những id đã lưu trong nhóm nhưng không còn trong danh sách ứng viên
 * (vd: nhân sự đã đổi phân quyền / nghỉ việc) để Admin vẫn thấy và gỡ được.
 */
function withMissingSelected(candidates: NormalizedErpUser[], selectedIds: string[]) {
  const known = new Set(candidates.map((u) => u.id))
  const missing = selectedIds
    .filter((id) => !known.has(id))
    .map((id) => normalizeErpUser({ id, first_name: `Nhân sự #${id}` }))
  return [...candidates, ...missing]
}

export const GroupFormModal: React.FC<GroupFormModalProps> = ({
  isOpen,
  mode,
  group,
  leaderCandidates,
  memberCandidates,
  groups,
  onClose,
}) => {
  const activeErp = useAuthStore((s) => s.activeErp)
  const createMutation = useCreateUserGroupMutation()
  const updateMutation = useUpdateUserGroupMutation()
  const deleteMutation = useDeleteUserGroupMutation()

  const [name, setName] = useState('')
  const [leaderIds, setLeaderIds] = useState<string[]>([])
  const [memberIds, setMemberIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  // Nạp dữ liệu mỗi lần mở modal
  useEffect(() => {
    if (!isOpen) return
    setName(group?.name || '')
    setLeaderIds(group?.leaderIds || [])
    setMemberIds(group?.memberIds || [])
    setError('')
    setConfirmDelete(false)
  }, [isOpen, group])

  const knownIds = useMemo(
    () => new Set([...leaderCandidates, ...memberCandidates].map((u) => u.id)),
    [leaderCandidates, memberCandidates],
  )

  // Nhóm hiện tại của từng nhân viên (để cảnh báo sẽ chuyển nhóm)
  const memberGroupName = useMemo(() => {
    const map = new Map<string, string>()
    groups.forEach((g) => {
      if (g.id === group?.id) return
      g.memberIds.forEach((id) => map.set(id, g.name))
    })
    return map
  }, [groups, group?.id])

  const movingCount = memberIds.filter((id) => memberGroupName.has(id)).length
  const isPending = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending

  const handleSubmit = async () => {
    const input = {
      name,
      leaderIds,
      memberIds,
    }
    const validation = validateGroupInput(input, groups, activeErp, group?.id)
    if (validation) {
      setError(validation)
      return
    }
    setError('')
    try {
      if (mode === 'create') {
        await createMutation.mutateAsync(input)
      } else if (group) {
        await updateMutation.mutateAsync({ groupId: group.id, input })
      }
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Không thể lưu nhóm.')
    }
  }

  const handleDelete = async () => {
    if (!group) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    try {
      await deleteMutation.mutateAsync({ groupId: group.id, name: group.name })
      onClose()
    } catch (err: any) {
      setError(err?.message || 'Không thể xóa nhóm.')
    }
  }

  const footer = (
    <>
      {mode === 'edit' && (
        <button
          type="button"
          className={`ug-btn ${confirmDelete ? 'ug-btn-danger' : 'ug-btn-ghost-danger'}`}
          onClick={handleDelete}
          disabled={isPending}
          style={{ marginRight: 'auto' }}
        >
          <Trash2 size={15} />
          {confirmDelete ? 'Bấm lần nữa để xóa nhóm' : 'Xóa nhóm'}
        </button>
      )}
      <button type="button" className="ug-btn ug-btn-ghost" onClick={onClose} disabled={isPending}>
        Hủy
      </button>
      <button type="button" className="ug-btn ug-btn-primary" onClick={handleSubmit} disabled={isPending}>
        {createMutation.isPending || updateMutation.isPending ? (
          <Loader2 size={15} className="animate-spin" />
        ) : (
          <Save size={15} />
        )}
        {mode === 'create' ? 'Tạo nhóm' : 'Lưu nhóm'}
      </button>
    </>
  )

  return (
    <Modal
      isOpen={isOpen}
      onClose={isPending ? () => undefined : onClose}
      eyebrow={mode === 'create' ? 'Nhóm cộng tác viên' : 'Quản lý nhóm'}
      title={mode === 'create' ? 'Tạo nhóm CTV mới' : `Chỉnh sửa nhóm: ${group?.name || ''}`}
      size="lg"
      footer={footer}
    >
      <div className="ug-form">
        <label className="ug-field">
          <span>
            Tên nhóm <em>*</em>
          </span>
          <input
            type="text"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Nhóm CTV Hà Đông"
            autoFocus
          />
        </label>

        <div className="ug-field">
          <span>
            Trưởng nhóm <em>*</em> <small>(chọn được nhiều người)</small>
          </span>
          <UserPickerList
            label="Trưởng nhóm"
            users={withMissingSelected(leaderCandidates, leaderIds)}
            selectedIds={leaderIds}
            onChange={setLeaderIds}
            disabledIds={memberIds}
            getHint={(u) => {
              if (memberIds.includes(u.id)) return 'Đang chọn làm thành viên'
              return knownIds.has(u.id) ? u.chucVu : 'Không còn trong danh sách ERP'
            }}
            emptyText="Chưa có nhân sự nào trong danh sách ERP."
            maxHeight={170}
          />
        </div>
        <div className="ug-field">
          <span>
            Thành viên <small>(chỉ nhân sự có phân quyền Nhân viên)</small>
          </span>
          <UserPickerList
            label="Thành viên"
            users={withMissingSelected(memberCandidates, memberIds)}
            selectedIds={memberIds}
            onChange={setMemberIds}
            disabledIds={leaderIds}
            getHint={(u) => {
              if (leaderIds.includes(u.id)) return 'Đang chọn làm trưởng nhóm'
              if (!knownIds.has(u.id)) return 'Không còn là Nhân viên'
              const current = memberGroupName.get(u.id)
              return current ? `Đang ở: ${current}` : null
            }}
            emptyText="Chưa có nhân sự nào có phân quyền Nhân viên."
          />
          {movingCount > 0 && (
            <small className="ug-field-warn">
              {movingCount} nhân viên đang thuộc nhóm khác sẽ được chuyển sang nhóm này (mỗi nhân viên chỉ
              thuộc 1 nhóm).
            </small>
          )}
        </div>

        {error && (
          <div className="ug-error" role="alert">
            <AlertCircle size={15} /> {error}
          </div>
        )}
      </div>
    </Modal>
  )
}

export default GroupFormModal
