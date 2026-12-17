import { useMemo, useSyncExternalStore } from 'react'
import { ErpSource } from '../types/api'
import { toUid } from '../types/chatV2'
import { ChatV2Service } from './chatV2.service'
import {
  ChatV2Engine,
  ChatV2State,
  selectPendingFriendRequests,
  selectTotalUnread,
  selectUnreadByConv,
} from './chatV2Engine'

/**
 * Một engine duy nhất cho cả ứng dụng (chạy nền để có thông báo & nút đỏ ở mọi trang),
 * gắn với tài khoản đang đăng nhập.
 */
let engine: ChatV2Engine | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function getChatV2Engine(): ChatV2Engine | null {
  return engine
}

export function startChatV2(args: {
  erp: ErpSource
  userId: string | number
  userName: string
  isAdmin?: boolean
}): ChatV2Engine {
  const me = toUid(args.erp, args.userId)
  if (engine && engine.me === me) {
    engine.isAdmin = Boolean(args.isAdmin)
    return engine
  }
  stopChatV2()
  engine = new ChatV2Engine({
    service: new ChatV2Service(args.erp),
    erp: args.erp,
    me,
    meName: args.userName || 'Tôi',
    isAdmin: args.isAdmin,
  })
  void engine.start()
  emit()
  return engine
}

export function stopChatV2(): void {
  if (!engine) return
  engine.stop()
  engine = null
  emit()
}

const subscribeEngine = (cb: () => void) => {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Engine hiện tại (null khi chưa đăng nhập) */
export function useChatV2Engine(): ChatV2Engine | null {
  return useSyncExternalStore(subscribeEngine, getChatV2Engine, getChatV2Engine)
}

const EMPTY_STATE_SUBSCRIBE = () => () => undefined

/** Toàn bộ state chat (render lại mỗi khi state đổi) */
export function useChatV2State(): ChatV2State | null {
  const eng = useChatV2Engine()
  return useSyncExternalStore(
    eng ? eng.store.subscribe : EMPTY_STATE_SUBSCRIBE,
    () => (eng ? eng.store.getState() : null),
    () => (eng ? eng.store.getState() : null),
  )
}

/** Số tin chưa đọc + lời mời kết bạn đang chờ, dùng cho nút đỏ trên thanh menu */
export function useChatV2Badge(): { unread: number; requests: number; total: number } {
  const eng = useChatV2Engine()
  const state = useChatV2State()
  return useMemo(() => {
    if (!eng || !state) return { unread: 0, requests: 0, total: 0 }
    const unread = selectTotalUnread(state, eng.me)
    const requests = selectPendingFriendRequests(state)
    return { unread, requests, total: unread + requests }
  }, [eng, state])
}

export function useChatV2UnreadByConv(): Record<string, number> {
  const eng = useChatV2Engine()
  const state = useChatV2State()
  return useMemo(() => (eng && state ? selectUnreadByConv(state, eng.me) : {}), [eng, state])
}
