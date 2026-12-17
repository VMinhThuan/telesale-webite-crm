import React, { useMemo, useState } from 'react'
import { Crown, FileText, Film, PlayCircle, UserMinus, UserPlus, Users, X } from 'lucide-react'
import { ChatDirectoryUser } from '../../hooks/useChatV2'
import { ChatV2Conversation, ChatV2Message, sharedFilesOf } from '../../types/chatV2'
import { ConvView, formatBytes, getInitials, toneFor } from './chatV2Ui'

interface ChatInfoProps {
  me: string
  conv: ChatV2Conversation
  view: ConvView
  messages: ChatV2Message[]
  hasMoreHistory: boolean
  canManage: boolean
  byUid: Record<string, ChatDirectoryUser>
  nameOf: (uid: string) => string
  onAddMembers: () => void
  onRemoveMember: (uid: string) => void
  onLoadOlder: () => void
  onClose?: () => void
}

export const ChatInfo: React.FC<ChatInfoProps> = ({
  me,
  conv,
  view,
  messages,
  hasMoreHistory,
  canManage,
  byUid,
  nameOf,
  onAddMembers,
  onRemoveMember,
  onLoadOlder,
  onClose,
}) => {
  const [confirmUid, setConfirmUid] = useState<string | null>(null)
  const shared = useMemo(() => sharedFilesOf(messages), [messages])

  // Người tạo nhóm lên đầu, sau đó theo tên
  const members = useMemo(
    () =>
      [...conv.memberIds].sort((a, b) => {
        if (a === conv.createdBy) return -1
        if (b === conv.createdBy) return 1
        return nameOf(a).localeCompare(nameOf(b), 'vi')
      }),
    [conv.memberIds, conv.createdBy, nameOf],
  )

  return (
    <aside className="cv2-info" aria-label="Thông tin hội thoại">
      <div className="cv2-info-head">
        <h3>Thông tin hội thoại</h3>
        {onClose && (
          <button type="button" className="cv2-icon-btn" onClick={onClose} aria-label="Đóng thông tin">
            <X size={18} />
          </button>
        )}
      </div>

      <div className="cv2-info-body">
        <div className="cv2-info-who">
          <span className={`cv2-avatar big ${view.tone}`}>
            {view.isGroup ? <Users size={26} /> : getInitials(view.title)}
          </span>
          <strong>{view.title}</strong>
          <small>{view.isGroup ? `Nhóm · ${conv.memberIds.length} thành viên` : view.subtitle || 'Nhân viên'}</small>
        </div>

        {view.isGroup && (
          <section className="cv2-info-sec" aria-label="Thành viên nhóm">
            <div className="cv2-info-sec-head">
              <h4>Thành viên ({conv.memberIds.length})</h4>
              {canManage && (
                <button type="button" className="cv2-link-btn" onClick={onAddMembers}>
                  <UserPlus size={14} /> Thêm
                </button>
              )}
            </div>
            <ul className="cv2-members">
              {members.map((uid) => {
                const isMe = uid === me
                const isOwner = uid === conv.createdBy
                const name = isMe ? `${nameOf(uid)} (Bạn)` : nameOf(uid)
                const canRemove = canManage && !isOwner
                return (
                  <li key={uid} data-testid="cv2-member">
                    <span className={`cv2-avatar sm ${toneFor(uid)}`}>{getInitials(nameOf(uid))}</span>
                    <span className="cv2-member-text">
                      <b>{name}</b>
                      <small>{byUid[uid]?.chucVu || ''}</small>
                    </span>
                    {isOwner && (
                      <span className="cv2-owner" title="Người tạo nhóm">
                        <Crown size={12} /> Người tạo
                      </span>
                    )}
                    {canRemove &&
                      (confirmUid === uid ? (
                        <span className="cv2-confirm">
                          <button
                            type="button"
                            className="cv2-mini no"
                            onClick={() => {
                              setConfirmUid(null)
                              onRemoveMember(uid)
                            }}
                            aria-label={`Xác nhận xóa ${nameOf(uid)}`}
                          >
                            Xóa
                          </button>
                          <button type="button" className="cv2-mini" onClick={() => setConfirmUid(null)} aria-label="Hủy">
                            Hủy
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="cv2-mini no"
                          title="Xóa khỏi nhóm"
                          aria-label={`Xóa ${nameOf(uid)} khỏi nhóm`}
                          onClick={() => setConfirmUid(uid)}
                        >
                          <UserMinus size={14} />
                        </button>
                      ))}
                  </li>
                )
              })}
            </ul>
            {!canManage && (
              <p className="cv2-info-hint">Chỉ người tạo nhóm hoặc admin mới thêm / xóa được thành viên.</p>
            )}
          </section>
        )}

        <section className="cv2-info-sec" aria-label="Ảnh và video đã chia sẻ">
          <div className="cv2-info-sec-head">
            <h4>Ảnh & video ({shared.media.length})</h4>
          </div>
          {shared.media.length === 0 ? (
            <p className="cv2-info-hint">Chưa có ảnh hoặc video nào được chia sẻ.</p>
          ) : (
            <div className="cv2-media-grid">
              {shared.media.map((m) => (
                <a
                  key={m.id}
                  href={m.file!.url}
                  target="_blank"
                  rel="noreferrer"
                  title={m.file!.name}
                  data-testid="cv2-shared-media"
                >
                  {m.kind === 'image' ? (
                    <img src={m.file!.url} alt={m.file!.name} loading="lazy" />
                  ) : (
                    <span className="cv2-video-thumb">
                      <Film size={18} />
                      <PlayCircle size={20} />
                    </span>
                  )}
                </a>
              ))}
            </div>
          )}
        </section>

        <section className="cv2-info-sec" aria-label="Tệp đã chia sẻ">
          <div className="cv2-info-sec-head">
            <h4>Tệp đã chia sẻ ({shared.files.length})</h4>
          </div>
          {shared.files.length === 0 ? (
            <p className="cv2-info-hint">Chưa có tệp nào được chia sẻ.</p>
          ) : (
            <ul className="cv2-shared-files">
              {shared.files.map((m) => (
                <li key={m.id} data-testid="cv2-shared-file">
                  <a href={m.file!.url} target="_blank" rel="noreferrer" download={m.file!.name}>
                    <FileText size={20} />
                    <span>
                      <b>{m.file!.name}</b>
                      <small>
                        {formatBytes(m.file!.size)} · {m.fromName}
                      </small>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          {hasMoreHistory && (
            <button type="button" className="cv2-link-btn center" onClick={onLoadOlder}>
              Tải thêm tin cũ để tìm tệp
            </button>
          )}
        </section>
      </div>
    </aside>
  )
}
