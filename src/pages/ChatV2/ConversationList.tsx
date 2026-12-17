import React, { useMemo, useState } from 'react'
import { Check, MessageSquarePlus, Search, Users, X } from 'lucide-react'
import { ChatDirectoryUser } from '../../hooks/useChatV2'
import { ChatV2Conversation, ChatV2Message, ChatV2UserState } from '../../types/chatV2'
import {
  ConvView,
  describeConversation,
  getInitials,
  lastMessageOf,
  listTime,
  normalizeSearch,
  previewOf,
  toneFor,
} from './chatV2Ui'

interface ConversationListProps {
  me: string
  user: ChatV2UserState
  messages: Record<string, ChatV2Message[]>
  unread: Record<string, number>
  activeConvId: string | null
  users: ChatDirectoryUser[]
  byUid: Record<string, ChatDirectoryUser>
  isLoadingUsers: boolean
  onSelectConv: (id: string) => void
  onOpenUser: (uid: string, name: string) => void
  onCreateGroup: () => void
  onAccept: (uid: string, name: string) => void
  onDecline: (uid: string) => void
}

export const ConversationList: React.FC<ConversationListProps> = ({
  me,
  user,
  messages,
  unread,
  activeConvId,
  users,
  byUid,
  isLoadingUsers,
  onSelectConv,
  onOpenUser,
  onCreateGroup,
  onAccept,
  onDecline,
}) => {
  const [tab, setTab] = useState<'chats' | 'friends'>('chats')
  const [query, setQuery] = useState('')

  const nameOf = (uid: string) => byUid[uid]?.name || user.names[uid] || 'Đồng nghiệp'

  // Hội thoại đã có tin nhắn hoặc đang mở, mới nhất trước
  const views = useMemo(() => {
    const items = user.conversations
      .filter((c) => (messages[c.id]?.length || 0) > 0 || c.id === activeConvId || c.type === 'group')
      .map((c: ChatV2Conversation) => {
        const view: ConvView = describeConversation(c, me, byUid, user.names)
        const last = lastMessageOf(messages[c.id])
        return { view, last, sortKey: last?.ts || c.createdAt }
      })
    return items.sort((a, b) => (a.sortKey < b.sortKey ? 1 : -1))
  }, [user.conversations, user.names, messages, activeConvId, me, byUid])

  const q = normalizeSearch(query)
  const filteredViews = q ? views.filter((v) => normalizeSearch(v.view.title).includes(q)) : views

  // Tìm người dùng trong toàn bộ danh bạ ERP
  const foundUsers = useMemo(() => {
    if (!q) return []
    return users
      .filter((u) => normalizeSearch(u.name).includes(q) || normalizeSearch(u.email || '').includes(q))
      .slice(0, 30)
  }, [users, q])

  const friendUsers = [...user.friends].sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'vi'))

  return (
    <aside className="cv2-list" aria-label="Danh sách hội thoại">
      <div className="cv2-list-head">
        <h2>Chat nội bộ</h2>
        <button type="button" className="cv2-round-btn" onClick={onCreateGroup} title="Tạo nhóm chat" aria-label="Tạo nhóm chat">
          <Users size={16} />
        </button>
      </div>

      <div className="cv2-search">
        <Search size={15} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm người dùng hoặc cuộc trò chuyện..."
          aria-label="Tìm kiếm người dùng"
        />
        {query && (
          <button type="button" onClick={() => setQuery('')} aria-label="Xóa tìm kiếm">
            <X size={14} />
          </button>
        )}
      </div>

      {!q && (
        <div className="cv2-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chats'}
            className={tab === 'chats' ? 'is-active' : ''}
            onClick={() => setTab('chats')}
          >
            Tin nhắn
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'friends'}
            className={tab === 'friends' ? 'is-active' : ''}
            onClick={() => setTab('friends')}
          >
            Bạn bè ({user.friends.length})
            {user.incoming.length > 0 && <i className="cv2-dot" aria-label={`${user.incoming.length} lời mời`} />}
          </button>
        </div>
      )}

      <div className="cv2-list-body">
        {q ? (
          <>
            {filteredViews.length > 0 && <div className="cv2-section">HỘI THOẠI</div>}
            {filteredViews.map(({ view, last }) => (
              <ConvRow key={view.id} view={view} last={last} me={me} unread={unread[view.id] || 0} active={activeConvId === view.id} onClick={() => onSelectConv(view.id)} />
            ))}
            <div className="cv2-section">NGƯỜI DÙNG {isLoadingUsers ? '(đang tải...)' : `(${foundUsers.length})`}</div>
            {foundUsers.length === 0 && !isLoadingUsers && (
              <div className="cv2-list-empty">Không tìm thấy người dùng "{query}".</div>
            )}
            {foundUsers.map((u) => (
              <button key={u.uid} type="button" className="cv2-row" onClick={() => { onOpenUser(u.uid, u.name); setQuery('') }}>
                <span className={`cv2-avatar ${toneFor(u.uid)}`}>{getInitials(u.name)}</span>
                <span className="cv2-row-main">
                  <strong>{u.name}</strong>
                  <small>{u.chucVu || u.department || 'Nhân viên'}</small>
                </span>
                <span className="cv2-row-action" title="Nhắn tin"><MessageSquarePlus size={16} /></span>
              </button>
            ))}
          </>
        ) : tab === 'chats' ? (
          <>
            {filteredViews.length === 0 && (
              <div className="cv2-list-empty">
                Chưa có cuộc trò chuyện nào.
                <br />
                Hãy tìm tên đồng nghiệp ở ô tìm kiếm phía trên để bắt đầu nhắn tin.
              </div>
            )}
            {filteredViews.map(({ view, last }) => (
              <ConvRow key={view.id} view={view} last={last} me={me} unread={unread[view.id] || 0} active={activeConvId === view.id} onClick={() => onSelectConv(view.id)} />
            ))}
          </>
        ) : (
          <>
            {user.incoming.length > 0 && <div className="cv2-section">LỜI MỜI KẾT BẠN ({user.incoming.length})</div>}
            {user.incoming.map((uid) => (
              <div key={uid} className="cv2-row is-static">
                <span className={`cv2-avatar ${toneFor(uid)}`}>{getInitials(nameOf(uid))}</span>
                <span className="cv2-row-main">
                  <strong>{nameOf(uid)}</strong>
                  <small>muốn kết bạn với bạn</small>
                </span>
                <span className="cv2-row-btns">
                  <button type="button" className="cv2-mini ok" onClick={() => onAccept(uid, nameOf(uid))} aria-label={`Chấp nhận ${nameOf(uid)}`} title="Chấp nhận"><Check size={14} /></button>
                  <button type="button" className="cv2-mini no" onClick={() => onDecline(uid)} aria-label={`Từ chối ${nameOf(uid)}`} title="Từ chối"><X size={14} /></button>
                </span>
              </div>
            ))}
            <div className="cv2-section">BẠN BÈ ({friendUsers.length})</div>
            {friendUsers.length === 0 && (
              <div className="cv2-list-empty">
                Chưa có bạn bè. Tìm một đồng nghiệp rồi bấm <b>Kết bạn</b> ở khung chat.
              </div>
            )}
            {friendUsers.map((uid) => (
              <button key={uid} type="button" className="cv2-row" onClick={() => onOpenUser(uid, nameOf(uid))}>
                <span className={`cv2-avatar ${toneFor(uid)}`}>{getInitials(nameOf(uid))}</span>
                <span className="cv2-row-main">
                  <strong>{nameOf(uid)}</strong>
                  <small>{byUid[uid]?.chucVu || 'Bạn bè'}</small>
                </span>
              </button>
            ))}
            {user.outgoing.length > 0 && <div className="cv2-section">ĐÃ GỬI LỜI MỜI ({user.outgoing.length})</div>}
            {user.outgoing.map((uid) => (
              <div key={uid} className="cv2-row is-static">
                <span className={`cv2-avatar ${toneFor(uid)}`}>{getInitials(nameOf(uid))}</span>
                <span className="cv2-row-main">
                  <strong>{nameOf(uid)}</strong>
                  <small>đang chờ chấp nhận</small>
                </span>
              </div>
            ))}
          </>
        )}
      </div>
    </aside>
  )
}

const ConvRow: React.FC<{
  view: ConvView
  last?: ChatV2Message
  me: string
  unread: number
  active: boolean
  onClick: () => void
}> = ({ view, last, me, unread, active, onClick }) => (
  <button type="button" className={`cv2-row ${active ? 'is-active' : ''}`} onClick={onClick} aria-current={active}>
    <span className={`cv2-avatar ${view.tone}`}>{view.isGroup ? <Users size={18} /> : getInitials(view.title)}</span>
    <span className="cv2-row-main">
      <strong>{view.title}</strong>
      <small className={unread > 0 ? 'is-unread' : ''}>{previewOf(last, me, view.isGroup)}</small>
    </span>
    <span className="cv2-row-meta">
      {last && <time>{listTime(last.ts)}</time>}
      {unread > 0 && <b aria-label={`${unread} tin chưa đọc`}>{unread > 99 ? '99+' : unread}</b>}
    </span>
  </button>
)
