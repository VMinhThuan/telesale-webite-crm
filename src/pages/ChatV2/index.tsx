import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { canManageGroup } from '../../types/chatV2'
import { useChatDirectory } from '../../hooks/useChatV2'
import { useChatV2Engine, useChatV2State, useChatV2UnreadByConv } from '../../services/chatV2Runtime'
import { notify } from '../../utils/notify'
import { ConversationList } from './ConversationList'
import { AddMembersModal } from './AddMembersModal'
import { ChatInfo } from './ChatInfo'
import { GroupModal } from './GroupModal'
import { MessageThread } from './MessageThread'
import { describeConversation } from './chatV2Ui'

export const ChatV2: React.FC = () => {
  const engine = useChatV2Engine()
  const state = useChatV2State()
  const unread = useChatV2UnreadByConv()
  const { users, byUid, isLoading: isLoadingUsers } = useChatDirectory()
  const [groupOpen, setGroupOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(() => (typeof window === 'undefined' ? true : window.innerWidth > 1200))
  const [mobileView, setMobileView] = useState<'list' | 'thread' | 'info'>('list')

  // Báo cho engine biết trang đang mở (nhịp hỏi nhanh, không báo toast cho hội thoại đang xem)
  useEffect(() => {
    if (!engine) return
    const sync = () => engine.setViewing(document.visibilityState === 'visible')
    sync()
    void engine.refreshNow()
    document.addEventListener('visibilitychange', sync)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      engine.setViewing(false)
    }
  }, [engine])

  const activeConv = useMemo(
    () => state?.user.conversations.find((c) => c.id === state.activeConvId) || null,
    [state],
  )
  const view = useMemo(
    () => (activeConv && engine && state ? describeConversation(activeConv, engine.me, byUid, state.user.names) : null),
    [activeConv, engine, state, byUid],
  )

  const meUid = engine?.me
  const meName = engine?.meName
  const nameOf = useCallback(
    (uid: string) =>
      (uid === meUid ? meName : undefined) || byUid[uid]?.name || state?.user.names[uid] || 'Đồng nghiệp',
    [byUid, state?.user.names, meUid, meName],
  )

  const memberNames = useMemo(
    () => (activeConv?.type === 'group' ? activeConv.memberIds.map((u) => (engine && u === engine.me ? 'Bạn' : nameOf(u))) : []),
    [activeConv, engine, nameOf],
  )

  if (!engine || !state) {
    return <div className="cv2-page"><div className="cv2-loading">Đang khởi động Chat nội bộ...</div></div>
  }

  const guard = async (fn: () => Promise<unknown>, failMsg: string) => {
    try {
      await fn()
    } catch (err: any) {
      notify(err?.message || failMsg, { type: 'error' })
    }
  }

  const handleSendFiles = async (files: File[]) => {
    if (!activeConv) return
    for (const file of files) {
      const err = await engine.sendAttachment(activeConv.id, file)
      if (err) notify(err, { type: 'error' })
    }
  }

  const selectConv = (id: string) => {
    void engine.openConversation(id)
    setMobileView('thread')
  }

  return (
    <div className="cv2-page">
      {state.error && (
        <div className="cv2-conn-error" role="alert">
          <AlertTriangle size={14} /> {state.error}
        </div>
      )}
      <div className={`cv2-layout is-${mobileView} ${infoOpen && activeConv ? 'has-info' : ''}`}>
        <ConversationList
          me={engine.me}
          user={state.user}
          messages={state.messages}
          unread={unread}
          activeConvId={state.activeConvId}
          users={users}
          byUid={byUid}
          isLoadingUsers={isLoadingUsers}
          onSelectConv={selectConv}
          onOpenUser={(uid, name) => {
            engine.openDirect(uid, name)
            setMobileView('thread')
          }}
          onCreateGroup={() => setGroupOpen(true)}
          onAccept={(uid, name) => guard(() => engine.acceptFriend(uid, name), 'Không chấp nhận được lời mời.')}
          onDecline={(uid) => engine.declineFriend(uid)}
        />
        <MessageThread
          me={engine.me}
          conv={activeConv}
          view={view}
          messages={(activeConv && state.messages[activeConv.id]) || []}
          user={state.user}
          hasMore={Boolean(activeConv && state.historyMore[activeConv.id])}
          memberNames={memberNames}
          onBack={() => setMobileView('list')}
          infoOpen={infoOpen}
          onToggleInfo={() => {
            setInfoOpen((v) => !v)
            setMobileView((v) => (v === 'info' ? 'thread' : 'info'))
          }}
          onSendText={(text) => activeConv && void engine.sendText(activeConv.id, text)}
          onSendFiles={handleSendFiles}
          onRetry={(id) => activeConv && void engine.retry(activeConv.id, id)}
          onLoadOlder={() => activeConv && void engine.loadHistory(activeConv.id)}
          onAddFriend={(uid, name) => guard(async () => {
            await engine.sendFriendRequest(uid, name)
            notify('Đã gửi lời mời kết bạn.', { type: 'success' })
          }, 'Không gửi được lời mời.')}
          onAccept={(uid, name) => guard(() => engine.acceptFriend(uid, name), 'Không chấp nhận được lời mời.')}
          onDecline={(uid) => engine.declineFriend(uid)}
        />
        {infoOpen && activeConv && view && (
          <>
            <div className="cv2-info-backdrop" onClick={() => { setInfoOpen(false); setMobileView('thread') }} />
            <ChatInfo
              me={engine.me}
              conv={activeConv}
              view={view}
              messages={state.messages[activeConv.id] || []}
              hasMoreHistory={Boolean(state.historyMore[activeConv.id])}
              canManage={canManageGroup(activeConv, engine.me, engine.isAdmin)}
              byUid={byUid}
              nameOf={nameOf}
              onAddMembers={() => setAddOpen(true)}
              onRemoveMember={(uid) =>
                void engine.removeGroupMember(activeConv.id, uid).then((res) => {
                  notify(res.error || `Đã xóa ${nameOf(uid)} khỏi nhóm.`, { type: res.error ? 'error' : 'success' })
                })
              }
              onLoadOlder={() => void engine.loadHistory(activeConv.id)}
              onClose={() => { setInfoOpen(false); setMobileView('thread') }}
            />
          </>
        )}
      </div>

      {activeConv?.type === 'group' && (
        <AddMembersModal
          isOpen={addOpen}
          onClose={() => setAddOpen(false)}
          groupName={activeConv.name || 'Nhóm'}
          isAdmin={engine.isAdmin}
          addableUids={engine.getAddableUids(activeConv, users.map((u) => u.uid))}
          nameOf={nameOf}
          byUid={byUid}
          onAdd={async (uids) => {
            const names: Record<string, string> = {}
            uids.forEach((u) => (names[u] = nameOf(u)))
            const res = await engine.addGroupMembers(activeConv.id, uids, users.map((u) => u.uid), names)
            if (!res.error) notify(`Đã thêm ${uids.length} thành viên vào nhóm.`, { type: 'success' })
            return res
          }}
        />
      )}

      <GroupModal
        isOpen={groupOpen}
        onClose={() => setGroupOpen(false)}
        eligibleUids={engine.getGroupEligibleUids()}
        friendCount={state.user.friends.length}
        nameOf={nameOf}
        byUid={byUid}
        onCreate={async (name, members) => {
          const res = await engine.createGroup(name, members)
          if (!res.error) {
            notify('Đã tạo nhóm chat.', { type: 'success' })
            setMobileView('thread')
          }
          return res
        }}
      />
    </div>
  )
}

export default ChatV2
