import React, { useMemo, useState } from 'react'
import { AlertCircle, Info, Search } from 'lucide-react'
import { Modal } from '../../components/ui/Modal'
import { ChatDirectoryUser } from '../../hooks/useChatV2'
import { CHAT_LIMITS, MIN_GROUP_MEMBERS_EXCLUDING_CREATOR } from '../../types/chatV2'
import { getInitials, normalizeSearch, toneFor } from './chatV2Ui'

interface GroupModalProps {
  isOpen: boolean
  onClose: () => void
  /** uid những người đủ điều kiện (đã kết bạn + đã nhắn tin) */
  eligibleUids: string[]
  friendCount: number
  nameOf: (uid: string) => string
  byUid: Record<string, ChatDirectoryUser>
  onCreate: (name: string, memberUids: string[]) => Promise<{ error?: string }>
}

export const GroupModal: React.FC<GroupModalProps> = ({
  isOpen,
  onClose,
  eligibleUids,
  friendCount,
  nameOf,
  byUid,
  onCreate,
}) => {
  const [name, setName] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const candidates = useMemo(() => {
    const q = normalizeSearch(query)
    return eligibleUids
      .map((uid) => ({ uid, name: nameOf(uid), chucVu: byUid[uid]?.chucVu || '' }))
      .filter((u) => !q || normalizeSearch(u.name).includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
  }, [eligibleUids, query, nameOf, byUid])

  const toggle = (uid: string) =>
    setSelected((s) => (s.includes(uid) ? s.filter((x) => x !== uid) : [...s, uid]))

  const submit = async () => {
    setError(null)
    setSaving(true)
    const res = await onCreate(name, selected)
    setSaving(false)
    if (res.error) return setError(res.error)
    setName('')
    setSelected([])
    setQuery('')
    onClose()
  }

  const footer = (
    <>
      <button type="button" className="cv2-btn cv2-btn-ghost" onClick={onClose} disabled={saving}>
        Hủy
      </button>
      <button
        type="button"
        className="cv2-btn cv2-btn-primary"
        onClick={submit}
        disabled={saving || eligibleUids.length === 0}
      >
        {saving ? 'Đang tạo...' : 'Tạo nhóm'}
      </button>
    </>
  )

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Tạo nhóm chat" eyebrow="Chat nội bộ" size="md" footer={footer}>
      <div className="cv2-form">
        <div className="cv2-note">
          <Info size={15} />
          <span>
            Chỉ thêm được những người <b>đã kết bạn</b> và <b>đã nhắn tin</b> với bạn. Tối thiểu{' '}
            {MIN_GROUP_MEMBERS_EXCLUDING_CREATOR} thành viên, tối đa {CHAT_LIMITS.groupMembers} người.
          </span>
        </div>

        <label className="cv2-field">
          <span>
            Tên nhóm <em>*</em>
          </span>
          <input
            type="text"
            value={name}
            maxLength={CHAT_LIMITS.groupName}
            placeholder="VD: Nhóm telesale Hà Đông"
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
        </label>

        <div className="cv2-field">
          <span>
            Thành viên <em>*</em> <small>(đã chọn {selected.length})</small>
          </span>
          {eligibleUids.length === 0 ? (
            <div className="cv2-empty-box" role="status">
              {friendCount === 0
                ? 'Bạn chưa có bạn bè nào. Hãy kết bạn rồi nhắn tin trước khi tạo nhóm.'
                : 'Chưa có người nào vừa là bạn bè vừa đã nhắn tin với bạn. Hãy nhắn tin cho bạn bè trước.'}
            </div>
          ) : (
            <div className="cv2-pick">
              <div className="cv2-pick-search">
                <Search size={14} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Tìm theo tên..."
                  aria-label="Tìm thành viên"
                />
              </div>
              <div className="cv2-pick-list" role="group" aria-label="Thành viên nhóm">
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
        </div>

        {error && (
          <div className="cv2-error" role="alert">
            <AlertCircle size={15} /> {error}
          </div>
        )}
      </div>
    </Modal>
  )
}
