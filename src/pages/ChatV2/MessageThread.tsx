import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { ArrowLeft, Check, FileText, Info, MessageCircle, RotateCw, UserCheck, UserPlus, Users, X, Clock } from 'lucide-react'
import { ChatV2Conversation, ChatV2Message, ChatV2UserState } from '../../types/chatV2'
import { Composer } from './Composer'
import {
  ConvView,
  dayKey,
  dayLabel,
  formatBytes,
  formatClock,
  getInitials,
  toneFor,
} from './chatV2Ui'

interface MessageThreadProps {
  me: string
  conv: ChatV2Conversation | null
  view: ConvView | null
  messages: ChatV2Message[]
  user: ChatV2UserState
  hasMore: boolean
  memberNames: string[]
  onBack?: () => void
  infoOpen: boolean
  onToggleInfo: () => void
  onSendText: (text: string) => void
  onSendFiles: (files: File[]) => void
  onRetry: (messageId: string) => void
  onLoadOlder: () => void
  onAddFriend: (uid: string, name: string) => void
  onAccept: (uid: string, name: string) => void
  onDecline: (uid: string) => void
}

export const MessageThread: React.FC<MessageThreadProps> = ({
  me,
  conv,
  view,
  messages,
  user,
  hasMore,
  memberNames,
  onBack,
  infoOpen,
  onToggleInfo,
  onSendText,
  onSendFiles,
  onRetry,
  onLoadOlder,
  onAddFriend,
  onAccept,
  onDecline,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickRef = useRef(true)
  const lastCountRef = useRef(0)

  // Tự cuộn xuống tin mới nhất: khi đang ở đáy, hoặc khi chính mình vừa gửi
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const last = messages[messages.length - 1]
    const grew = messages.length > lastCountRef.current
    if (stickRef.current || (grew && last?.from === me)) el.scrollTop = el.scrollHeight
    lastCountRef.current = messages.length
  }, [messages, me])

  useEffect(() => {
    stickRef.current = true
    lastCountRef.current = 0
  }, [conv?.id])

  const grouped = useMemo(() => {
    const out: Array<{ day: string; label: string; items: ChatV2Message[] }> = []
    messages.forEach((m) => {
      const key = dayKey(m.ts)
      const last = out[out.length - 1]
      if (last && last.day === key) last.items.push(m)
      else out.push({ day: key, label: dayLabel(m.ts), items: [m] })
    })
    return out
  }, [messages])

  if (!conv || !view) {
    return (
      <section className="cv2-thread cv2-thread-empty">
        <MessageCircle size={44} />
        <h3>Chat nội bộ</h3>
        <p>Chọn một cuộc trò chuyện hoặc tìm đồng nghiệp ở ô tìm kiếm để bắt đầu nhắn tin.</p>
      </section>
    )
  }

  const partner = view.partnerUid
  const isFriend = partner ? user.friends.includes(partner) : false
  const sentRequest = partner ? user.outgoing.includes(partner) : false
  const gotRequest = partner ? user.incoming.includes(partner) : false

  return (
    <section className="cv2-thread" aria-label={`Cuộc trò chuyện với ${view.title}`}>
      <header className="cv2-thread-head">
        {onBack && (
          <button type="button" className="cv2-icon-btn" onClick={onBack} aria-label="Quay lại danh sách">
            <ArrowLeft size={18} />
          </button>
        )}
        <span className={`cv2-avatar ${view.tone}`}>{view.isGroup ? <Users size={18} /> : getInitials(view.title)}</span>
        <div className="cv2-thread-title">
          <h2>{view.title}</h2>
          <p title={view.isGroup ? memberNames.join(', ') : undefined}>
            {view.isGroup ? `${view.subtitle}: ${memberNames.join(', ')}` : view.subtitle || 'Nhân viên'}
          </p>
        </div>
        {partner && (
          <div className="cv2-thread-actions">
            {isFriend && (
              <span className="cv2-badge ok"><UserCheck size={13} /> Bạn bè</span>
            )}
            {!isFriend && sentRequest && (
              <span className="cv2-badge wait"><Clock size={13} /> Đã gửi lời mời</span>
            )}
            {!isFriend && !sentRequest && !gotRequest && (
              <button type="button" className="cv2-btn cv2-btn-outline" onClick={() => onAddFriend(partner, view.title)}>
                <UserPlus size={14} /> Kết bạn
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className={`cv2-icon-btn cv2-info-toggle ${infoOpen ? 'is-on' : ''}`}
          onClick={onToggleInfo}
          aria-label={infoOpen ? 'Ẩn thông tin hội thoại' : 'Hiện thông tin hội thoại'}
          aria-pressed={infoOpen}
          title="Thông tin hội thoại"
        >
          <Info size={18} />
        </button>
      </header>

      {partner && gotRequest && !isFriend && (
        <div className="cv2-banner" role="status">
          <span><b>{view.title}</b> muốn kết bạn với bạn.</span>
          <span className="cv2-banner-btns">
            <button type="button" className="cv2-btn cv2-btn-primary" onClick={() => onAccept(partner, view.title)}>
              <Check size={14} /> Chấp nhận
            </button>
            <button type="button" className="cv2-btn cv2-btn-ghost" onClick={() => onDecline(partner)}>
              <X size={14} /> Từ chối
            </button>
          </span>
        </div>
      )}

      <div
        className="cv2-messages"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
        }}
      >
        {hasMore && (
          <button type="button" className="cv2-older" onClick={onLoadOlder}>
            Xem tin nhắn cũ hơn
          </button>
        )}
        {messages.length === 0 && (
          <div className="cv2-no-msg">Chưa có tin nhắn. Hãy gửi lời chào đầu tiên 👋</div>
        )}
        {grouped.map((g) => (
          <div key={g.day}>
            <div className="cv2-day"><span>{g.label}</span></div>
            {g.items.map((m, i) => {
              const mine = m.from === me
              const prev = g.items[i - 1]
              const showName = view.isGroup && !mine && (!prev || prev.from !== m.from)
              return (
                <div key={m.id} className={`cv2-msg ${mine ? 'mine' : ''}`} data-testid="cv2-msg">
                  {!mine && (
                    <span className={`cv2-avatar sm ${toneFor(m.from)}`}>{getInitials(m.fromName)}</span>
                  )}
                  <div className="cv2-msg-col">
                    {showName && <small className="cv2-msg-name">{m.fromName}</small>}
                    <MessageBody m={m} mine={mine} />
                    <small className="cv2-msg-meta">
                      {formatClock(m.ts)}
                      {m.status === 'sending' && ' · Đang gửi...'}
                      {m.status === 'failed' && (
                        <button type="button" className="cv2-retry" onClick={() => onRetry(m.id)}>
                          <RotateCw size={11} /> Gửi lỗi – thử lại
                        </button>
                      )}
                    </small>
                  </div>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <Composer onSendText={onSendText} onSendFiles={onSendFiles} />
    </section>
  )
}

const MessageBody: React.FC<{ m: ChatV2Message; mine: boolean }> = ({ m, mine }) => {
  if (m.kind === 'image' && m.file) {
    return (
      <a href={m.file.url} target="_blank" rel="noreferrer" className="cv2-media" title={m.file.name}>
        <img src={m.file.url} alt={m.file.name} loading="lazy" />
      </a>
    )
  }
  if (m.kind === 'video' && m.file) {
    return (
      <div className="cv2-media">
        <video src={m.file.url} controls preload="metadata" />
      </div>
    )
  }
  if (m.kind === 'file' && m.file) {
    return (
      <a href={m.file.url} target="_blank" rel="noreferrer" download={m.file.name} className={`cv2-file ${mine ? 'mine' : ''}`}>
        <FileText size={22} />
        <span>
          <b>{m.file.name}</b>
          <small>{formatBytes(m.file.size)}</small>
        </span>
      </a>
    )
  }
  return <div className={`cv2-bubble ${mine ? 'mine' : ''}`}>{m.text}</div>
}
