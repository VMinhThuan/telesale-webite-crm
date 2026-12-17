import React, { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, X } from 'lucide-react'
import { ChatV2Toast } from '../../services/chatV2Engine'
import { useChatV2Engine, useChatV2State } from '../../services/chatV2Runtime'

const AUTO_DISMISS_MS = 6000
const NO_TOASTS: ChatV2Toast[] = []

/** Thông báo nhỏ góc dưới bên phải: người nhắn + nội dung tin nhắn. Bấm để mở cuộc trò chuyện. */
export const ChatV2Toasts: React.FC = () => {
  const engine = useChatV2Engine()
  const state = useChatV2State()
  const navigate = useNavigate()
  const toasts = state?.toasts ?? NO_TOASTS

  // Tự tắt sau vài giây
  useEffect(() => {
    if (!engine || toasts.length === 0) return
    const timers = toasts.map((t) => window.setTimeout(() => engine.dismissToast(t.id), AUTO_DISMISS_MS))
    return () => timers.forEach((id) => window.clearTimeout(id))
  }, [engine, toasts])

  if (!engine || toasts.length === 0) return null

  return (
    <div className="cv2-toasts" role="region" aria-label="Thông báo tin nhắn mới">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="cv2-toast"
          role="button"
          tabIndex={0}
          onClick={() => {
            engine.dismissToast(t.id)
            if (t.convId) void engine.openConversation(t.convId)
            navigate('/chat-v2')
          }}
          onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLElement).click()}
        >
          <span className="cv2-toast-icon"><MessageCircle size={16} /></span>
          <span className="cv2-toast-text">
            <b>{t.title}</b>
            <span>{t.body}</span>
          </span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={(e) => {
              e.stopPropagation()
              engine.dismissToast(t.id)
            }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}
