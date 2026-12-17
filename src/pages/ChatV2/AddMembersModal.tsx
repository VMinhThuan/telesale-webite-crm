import React, { useMemo, useState } from 'react'
import { AlertCircle, Info, Search } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { ChatDirectoryUser } from '../../hooks/useChatV2'
import { getInitials, normalizeSearch, toneFor } from './chatV2Ui'

interface AddMembersModalProps {
  isOpen: boolean
  onClose: () => void
  groupName: string
  /** uid có thể thêm */
  addableUids: string[]
  isAdmin: boolean
  nameOf: (uid: string) => string
  byUid: Record<string, ChatDirectoryUser>
  onAdd: (uids: string[]) => Promise<{ error?: string }>
}

export const AddMembersModal: React.FC<AddMembersModalProps> = ({
  isOpen,
  onClose,
  groupName,
  addableUids,
  isAdmin,
  nameOf,
  byUid,
  onAdd,
}) => {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const candidates = useMemo(() => {
    const q = normalizeSearch(query)
    return addableUids
      .map((uid) => ({ uid, name: nameOf(uid), chucVu: byUid[uid]?.chucVu || '' }))
      .filter((u) => !q || normalizeSearch(u.name).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [addableUids, query, nameOf, byUid])

  const toggle = (uid: string) => setSelected((s) => (s.includes(uid) ? s.filter((x) => x !== uid) : [...s, uid]))

  const submit = async () => {
    setError(null)
    setSaving(true)
    const res = await onAdd(selected)
    setSaving(false)
    if (res.error) return setError(res.error)
    setSelected([])
    setQuery('')
    onClose()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Thêm thành viên: ${groupName}`}
      eyebrow="Chat nội bộ"
      size="md"
      footer={
        <>
          <button type="button" className="cv2-btn cv2-btn-ghost" onClick={onClose} disabled={saving}>
            Hủy
          </button>
          <button
            type="button"
            className="cv2-btn cv2-btn-primary"
            onClick={submit}
            disabled={saving || selected.length === 0}
          >
            {saving ? 'Đang thêm...' : `Thêm ${selected.length > 0 ? `(${selected.length})` : ''}`}
          </button>
        </>
      }
    >
      <div className="cv2-form">
        <div className="cv2-note">
          <Info size={15} />
          <span>
            {isAdmin
              ? 'Admin có thể thêm bất kỳ ai trong danh bạ vào nhóm.'
              : 'Chỉ thêm được người đã kết bạn và đã nhắn tin với bạn.'}
          </span>
        </div>
        {addableUids.length === 0 ? (
          <div className="cv2-empty-box" role="status">
            Không còn ai có thể thêm vào nhóm này.
          </div>
        ) : (
          <div className="cv2-pick">
            <div className="cv2-pick-search">
              <Search size={14} />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm theo tên..."
                aria-label="Tìm người để thêm"
              />
            </div>
            <div className="cv2-pick-list" role="group" aria-label="Người có thể thêm">
              {candidates.length === 0 && <div className="cv2-pick-empty">Không tìm thấy kết quả.</div>}
              {candidates.map((u) => (
                <label key={u.uid} className={`cv2-pick-item ${selected.includes(u.uid) ? 'is-selected' : ''}`}>
                  <input type="checkbox" checked={selected.includes(u.uid)} onChange={() => toggle(u.uid)} />
                  <span className={`cv2-avatar sm ${toneFor(u.uid)}`}>{getInitials(u.name)}</span>
                  <span className="cv2-pick-text">
                    <b>{u.name}</b>
                    {u.chucVu && <small>{u.chucVu}</small>}
                  </span>
                </label>
              ))}
            </div>
          </div>
        )}
        {error && (
          <div className="cv2-error" role="alert">
            <AlertCircle size={15} /> {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
