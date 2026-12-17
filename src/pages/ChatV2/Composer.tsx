import React, { useEffect, useRef, useState } from 'react'
import { Paperclip, Send, Smile } from 'lucide-react'
import { CHAT_LIMITS, maskPhoneNumbers } from '../../types/chatV2'
import { EMOJI_GROUPS } from './emojis'

interface ComposerProps {
  disabled?: boolean
  onSendText: (text: string) => void
  onSendFiles: (files: File[]) => void
}

export const Composer: React.FC<ComposerProps> = ({ disabled, onSendText, onSendFiles }) => {
  const [text, setText] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const popRef = useRef<HTMLDivElement>(null)

  // Đóng bảng emoji khi bấm ra ngoài
  useEffect(() => {
    if (!emojiOpen) return
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) setEmojiOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [emojiOpen])

  const willMask = maskPhoneNumbers(text) !== text

  const submit = () => {
    const value = text.trim()
    if (!value || disabled) return
    onSendText(value)
    setText('')
    setEmojiOpen(false)
    inputRef.current?.focus()
  }

  const insertEmoji = (emoji: string) => {
    const el = inputRef.current
    if (!el) return setText((t) => t + emoji)
    const start = el.selectionStart ?? text.length
    const end = el.selectionEnd ?? text.length
    const next = text.slice(0, start) + emoji + text.slice(end)
    setText(next)
    requestAnimationFrame(() => {
      el.focus()
      el.setSelectionRange(start + emoji.length, start + emoji.length)
    })
  }

  return (
    <div className="cv2-composer">
      {willMask && (
        <div className="cv2-mask-note" role="status">
          🔒 Số điện thoại trong tin nhắn sẽ tự động được mã hóa thành ***
        </div>
      )}
      <div className="cv2-composer-row">
        <div className="cv2-emoji-wrap" ref={popRef}>
          <button
            type="button"
            className="cv2-icon-btn"
            aria-label="Chèn emoji"
            title="Emoji"
            disabled={disabled}
            onClick={() => setEmojiOpen((v) => !v)}
          >
            <Smile size={20} />
          </button>
          {emojiOpen && (
            <div className="cv2-emoji-panel" role="dialog" aria-label="Chọn emoji">
              {EMOJI_GROUPS.map((g) => (
                <div key={g.label}>
                  <div className="cv2-emoji-label">{g.label}</div>
                  <div className="cv2-emoji-grid">
                    {g.items.map((e) => (
                      <button key={e} type="button" onClick={() => insertEmoji(e)} aria-label={`Emoji ${e}`}>
                        {e}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          className="cv2-icon-btn"
          aria-label="Đính kèm ảnh, video, tệp"
          title="Ảnh, video, tệp (ảnh ≤10MB, video ≤50MB, tệp ≤25MB)"
          disabled={disabled}
          onClick={() => fileRef.current?.click()}
        >
          <Paperclip size={20} />
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          data-testid="cv2-file-input"
          onChange={(e) => {
            const files = Array.from(e.target.files || [])
            if (files.length) onSendFiles(files)
            e.target.value = ''
          }}
        />

        <textarea
          ref={inputRef}
          className="cv2-input"
          rows={1}
          value={text}
          maxLength={CHAT_LIMITS.text}
          placeholder="Nhập tin nhắn... (Enter để gửi, Shift+Enter xuống dòng)"
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData?.files || [])
            if (files.length) {
              e.preventDefault()
              onSendFiles(files)
            }
          }}
        />
        <button
          type="button"
          className="cv2-send"
          onClick={submit}
          disabled={disabled || !text.trim()}
          aria-label="Gửi tin nhắn"
        >
          <Send size={16} /> Gửi
        </button>
      </div>
    </div>
  )
}
