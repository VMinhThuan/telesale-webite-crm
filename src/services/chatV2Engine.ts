import { createStore, StoreApi } from 'zustand/vanilla'
import { ErpSource } from '../types/api'
import {
  CHAT_LIMITS,
  ChatInboxEvent,
  ChatV2Conversation,
  ChatV2Message,
  ChatV2UserState,
  canManageGroup,
  classifyFile,
  countUnread,
  directConvId,
  emptyUserState,
  getGroupEligibleUids,
  isDirectConvId,
  maskPhoneNumbers,
  mergeMessages,
  messagePreview,
  newId,
  otherMemberOfDirect,
  validateAddMembers,
  validateAttachment,
  validateGroupCreation,
  validateRemoveMember,
} from '../types/chatV2'
import { ChatV2Service, nextIso } from './chatV2.service'

export interface ChatV2Toast {
  id: string
  convId: string | null
  title: string
  body: string
  ts: string
}

export interface ChatV2State {
  ready: boolean
  error: string | null
  user: ChatV2UserState
  messages: Record<string, ChatV2Message[]>
  historyMore: Record<string, boolean>
  activeConvId: string | null
  /** Trang Chat V2 đang mở và tab đang hiển thị → tin tới hội thoại đang xem không báo toast */
  viewing: boolean
  toasts: ChatV2Toast[]
}

export interface ChatV2EngineOptions {
  service: ChatV2Service
  erp: ErpSource
  me: string
  meName: string
  /** Lưu đệm trên máy (mặc định localStorage) */
  cache?: Pick<Storage, 'getItem' | 'setItem'> | null
  /** Admin hệ thống: được thêm/xóa thành viên mọi nhóm */
  isAdmin?: boolean
  /** Chu kỳ hỏi chuông cửa (ms) */
  intervals?: { active: number; background: number; hidden: number }
}

const DEFAULT_INTERVALS = { active: 3000, background: 8000, hidden: 30000 }
const TOAST_MAX_AGE_MS = 2 * 60 * 1000
const SEEN_CAP = 2000

export class ChatV2Engine {
  readonly store: StoreApi<ChatV2State>
  readonly me: string
  readonly meName: string
  isAdmin: boolean
  private readonly service: ChatV2Service
  private readonly cache: Pick<Storage, 'getItem' | 'setItem'> | null
  private readonly intervals: { active: number; background: number; hidden: number }
  private readonly cacheKey: string

  private timer: ReturnType<typeof setTimeout> | null = null
  private running = false
  private polling = false
  private lastBell: string | null = null
  private cursor: string | null = null
  private seen = new Set<string>()
  /** Key hộp thư đã xử lý (không tải lại nội dung khi liệt kê lùi) */
  private seenKeys = new Set<string>()
  private stateDirty = false
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private cacheTimer: ReturnType<typeof setTimeout> | null = null
  private historyCursor: Record<string, string | null> = {}
  private pendingSends = new Map<string, () => Promise<void>>()

  constructor(opts: ChatV2EngineOptions) {
    this.service = opts.service
    this.me = opts.me
    this.meName = opts.meName
    this.isAdmin = Boolean(opts.isAdmin)
    this.intervals = opts.intervals || DEFAULT_INTERVALS
    this.cache =
      opts.cache === undefined
        ? typeof localStorage !== 'undefined'
          ? localStorage
          : null
        : opts.cache
    this.cacheKey = `salesflow_chatv2_${opts.me}`
    this.store = createStore<ChatV2State>(() => ({
      ready: false,
      error: null,
      user: emptyUserState(),
      messages: {},
      historyMore: {},
      activeConvId: null,
      viewing: false,
      toasts: [],
    }))
    this.loadCache()
  }

  get state(): ChatV2State {
    return this.store.getState()
  }

  private set(partial: Partial<ChatV2State> | ((s: ChatV2State) => Partial<ChatV2State>)) {
    this.store.setState(partial as any)
  }

  // ---------------------------------------------------------------- Bộ nhớ đệm trên máy

  private loadCache() {
    if (!this.cache) return
    try {
      const raw = this.cache.getItem(this.cacheKey)
      if (!raw) return
      const parsed = JSON.parse(raw)
      this.cursor = parsed.cursor || null
      this.seen = new Set(parsed.seen || [])
      this.seenKeys = new Set(parsed.seenKeys || [])
      this.set({
        user: { ...emptyUserState(), ...(parsed.user || {}) },
        messages: parsed.messages || {},
      })
    } catch {
      // bộ đệm hỏng: bỏ qua, sẽ tải lại từ R2
    }
  }

  private scheduleCacheSave() {
    if (!this.cache || this.cacheTimer) return
    this.cacheTimer = setTimeout(() => {
      this.cacheTimer = null
      try {
        const { user, messages } = this.state
        const trimmed: Record<string, ChatV2Message[]> = {}
        Object.entries(messages).forEach(([id, list]) => {
          trimmed[id] = list.filter((m) => m.status !== 'sending').slice(-CHAT_LIMITS.cachePerConv)
        })
        this.cache!.setItem(
          this.cacheKey,
          JSON.stringify({
            cursor: this.cursor,
            seen: Array.from(this.seen).slice(-SEEN_CAP),
            seenKeys: Array.from(this.seenKeys).slice(-SEEN_CAP),
            user,
            messages: trimmed,
          }),
        )
      } catch {
        // đầy bộ nhớ: bỏ qua
      }
    }, 800)
  }

  // ---------------------------------------------------------------- Vòng đời

  async start(): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      const remote = await this.service.getState(this.me)
      this.mergeRemoteState(remote)
      this.set({ ready: true, error: null })
    } catch (err: any) {
      // Vẫn chạy bằng bộ đệm; báo lỗi nhẹ để giao diện hiển thị
      this.set({ ready: true, error: err?.message || 'Không kết nối được kho chat (R2).' })
    }
    await this.poll(true)
    this.scheduleNext()
  }

  stop(): void {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.saveTimer) clearTimeout(this.saveTimer)
    if (this.cacheTimer) clearTimeout(this.cacheTimer)
    this.saveTimer = this.cacheTimer = null
  }

  private currentInterval(): number {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return this.intervals.hidden
    }
    return this.state.viewing ? this.intervals.active : this.intervals.background
  }

  private scheduleNext() {
    if (!this.running) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(async () => {
      await this.poll(false)
      this.scheduleNext()
    }, this.currentInterval())
  }

  /** Gọi khi người dùng mở trang chat / quay lại tab để cập nhật ngay */
  async refreshNow(): Promise<void> {
    await this.poll(true)
    this.scheduleNext()
  }

  setViewing(viewing: boolean) {
    if (this.state.viewing === viewing) return
    this.set({ viewing })
    if (viewing) {
      const active = this.state.activeConvId
      if (active) this.markRead(active)
      this.scheduleNext()
    }
  }

  private mergeRemoteState(remote: ChatV2UserState) {
    const local = this.state.user
    const remoteNewer = remote.updatedAt >= local.updatedAt
    const base = remoteNewer ? remote : local
    const other = remoteNewer ? local : remote
    const convMap = new Map<string, ChatV2Conversation>()
    ;[...other.conversations, ...base.conversations].forEach((c) => convMap.set(c.id, c))
    const readAt: Record<string, string> = { ...other.readAt }
    Object.entries(base.readAt).forEach(([k, v]) => {
      if (!readAt[k] || v > readAt[k]) readAt[k] = v
    })
    this.set({
      user: {
        ...base,
        conversations: Array.from(convMap.values()),
        readAt,
        names: { ...other.names, ...base.names },
        friends: Array.from(new Set([...base.friends, ...(remoteNewer ? [] : other.friends)])),
      },
    })
  }

  // ---------------------------------------------------------------- Hỏi chuông & xử lý hộp thư

  async poll(force: boolean): Promise<void> {
    if (this.polling) return
    this.polling = true
    try {
      const bell = await this.service.readDoorbell(this.me)
      if (!force && bell === this.lastBell) return
      const batch = await this.service.fetchInbox(this.me, this.cursor, this.seenKeys)
      this.lastBell = bell
      if (batch.keys.length > 0) {
        this.cursor = batch.cursor
        if (batch.events.length > 0) await this.processEvents(batch.events)
        batch.keys.forEach((k) => this.seenKeys.add(k))
        // Có thể còn nhiều hơn 1 trang
        if (batch.keys.length >= 200) this.lastBell = null
        this.scheduleCacheSave()
      }
      if (this.state.error) this.set({ error: null })
    } catch (err: any) {
      this.set({ error: err?.message || 'Mất kết nối kho chat, sẽ tự thử lại.' })
    } finally {
      this.polling = false
    }
  }

  async processEvents(events: ChatInboxEvent[]): Promise<void> {
    let userChanged = false
    const incomingByConv: Record<string, ChatV2Message[]> = {}
    const toasts: ChatV2Toast[] = []
    const removedConvs: string[] = []
    let user = this.state.user
    const now = Date.now()

    const addName = (uid: string, name?: string) => {
      if (name && user.names[uid] !== name) user = { ...user, names: { ...user.names, [uid]: name } }
    }
    const ensureConv = (conv: ChatV2Conversation) => {
      if (!user.conversations.some((c) => c.id === conv.id)) {
        user = { ...user, conversations: [...user.conversations, conv] }
        userChanged = true
      }
    }
    const toast = (convId: string | null, title: string, body: string, ts: string) => {
      if (now - Date.parse(ts) <= TOAST_MAX_AGE_MS) {
        toasts.push({ id: newId('t'), convId, title, body, ts })
      }
    }

    for (const event of events) {
      const key = `${event.kind}:${event.id}`
      if (this.seen.has(key)) continue
      this.seen.add(key)

      switch (event.kind) {
        case 'message': {
          const m = event.message
          if (m.from === this.me) break
          addName(m.from, m.fromName)
          let conv = event.conv
          if (!conv && isDirectConvId(m.convId)) {
            conv = {
              id: m.convId,
              type: 'direct',
              memberIds: [this.me, m.from],
              createdAt: m.ts,
            }
          }
          if (!conv && !user.conversations.some((c) => c.id === m.convId)) {
            conv = (await this.service.getGroupMeta(m.convId).catch(() => null)) || undefined
          }
          if (conv) ensureConv(conv)
          ;(incomingByConv[m.convId] ||= []).push(m)
          userChanged = true

          const viewingThis = this.state.viewing && this.state.activeConvId === m.convId
          const readAt = user.readAt[m.convId]
          if (!viewingThis && (!readAt || m.ts > readAt)) {
            const groupName = conv?.type === 'group' ? conv.name : undefined
            toast(
              m.convId,
              groupName ? `${m.fromName} · ${groupName}` : m.fromName,
              messagePreview(m),
              m.ts,
            )
          }
          break
        }
        case 'friend_request': {
          addName(event.from, event.fromName)
          if (user.friends.includes(event.from)) break
          if (user.outgoing.includes(event.from)) {
            // Hai bên cùng gửi lời mời → coi như đồng ý
            user = {
              ...user,
              friends: [...user.friends, event.from],
              outgoing: user.outgoing.filter((u) => u !== event.from),
            }
            this.service.sendFriendAccept(this.me, this.meName, event.from).catch(() => undefined)
          } else if (!user.incoming.includes(event.from)) {
            user = { ...user, incoming: [...user.incoming, event.from] }
            toast(null, event.fromName, 'đã gửi cho bạn lời mời kết bạn', event.ts)
          }
          userChanged = true
          break
        }
        case 'friend_accept': {
          addName(event.from, event.fromName)
          if (!user.friends.includes(event.from)) {
            user = {
              ...user,
              friends: [...user.friends, event.from],
              outgoing: user.outgoing.filter((u) => u !== event.from),
              incoming: user.incoming.filter((u) => u !== event.from),
            }
            toast(null, event.fromName, 'đã chấp nhận lời mời kết bạn của bạn', event.ts)
          }
          userChanged = true
          break
        }
        case 'group_updated': {
          addName(event.from, event.fromName)
          Object.entries(event.names || {}).forEach(([uid, n]) => addName(uid, n))
          const had = user.conversations.some((c) => c.id === event.conv.id)
          if (event.conv.memberIds.includes(this.me)) {
            user = {
              ...user,
              conversations: had
                ? user.conversations.map((c) => (c.id === event.conv.id ? event.conv : c))
                : [...user.conversations, event.conv],
            }
            if (!had) toast(event.conv.id, event.conv.name || 'Nhóm', 'Bạn đã được thêm vào nhóm', event.ts)
          } else if (had) {
            // Bị xóa khỏi nhóm: gỡ hội thoại và tin nhắn đệm
            user = { ...user, conversations: user.conversations.filter((c) => c.id !== event.conv.id) }
            removedConvs.push(event.conv.id)
            toast(null, event.conv.name || 'Nhóm', 'Bạn đã bị xóa khỏi nhóm', event.ts)
          }
          userChanged = true
          break
        }
        case 'group_created': {
          if (!user.conversations.some((c) => c.id === event.conv.id)) {
            ensureConv(event.conv)
            toast(event.conv.id, event.conv.name || 'Nhóm mới', 'Bạn đã được thêm vào nhóm', event.ts)
          }
          break
        }
      }
    }

    this.set((s) => {
      const messages = { ...s.messages }
      Object.entries(incomingByConv).forEach(([convId, list]) => {
        messages[convId] = mergeMessages(messages[convId] || [], list)
      })
      removedConvs.forEach((id) => delete messages[id])
      return {
        user,
        messages,
        toasts: [...s.toasts, ...toasts].slice(-5),
        activeConvId: removedConvs.includes(s.activeConvId || '') ? null : s.activeConvId,
      }
    })

    // Đang xem đúng hội thoại → đánh dấu đã đọc ngay
    const active = this.state.activeConvId
    if (active && this.state.viewing && incomingByConv[active]) this.markRead(active)
    if (userChanged) this.queueStateSave()
    this.scheduleCacheSave()
  }

  // ---------------------------------------------------------------- Lưu state lên R2 (gộp nhiều thay đổi)

  private queueStateSave() {
    this.stateDirty = true
    if (this.saveTimer) return
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      void this.flushState()
    }, 1500)
  }

  async flushState(): Promise<void> {
    if (!this.stateDirty) return
    this.stateDirty = false
    try {
      await this.service.saveState(this.me, this.state.user)
    } catch {
      this.stateDirty = true // thử lại lần sau
    }
    this.scheduleCacheSave()
  }

  private updateUser(fn: (u: ChatV2UserState) => ChatV2UserState) {
    this.set((s) => ({ user: fn(s.user) }))
    this.queueStateSave()
    this.scheduleCacheSave()
  }

  // ---------------------------------------------------------------- Hội thoại

  /** Lấy hội thoại theo id, nếu chưa có và là 1-1 thì dựng tạm */
  getConversation(convId: string): ChatV2Conversation | undefined {
    return this.state.user.conversations.find((c) => c.id === convId)
  }

  /** Mở (hoặc chuẩn bị) hội thoại 1-1 với một người */
  openDirect(otherUid: string, otherName?: string): string {
    const convId = directConvId(this.me, otherUid)
    if (!this.getConversation(convId)) {
      const conv: ChatV2Conversation = {
        id: convId,
        type: 'direct',
        memberIds: [this.me, otherUid],
        createdAt: new Date().toISOString(),
      }
      this.updateUser((u) => ({
        ...u,
        conversations: [...u.conversations, conv],
        names: otherName ? { ...u.names, [otherUid]: otherName } : u.names,
      }))
    }
    void this.openConversation(convId)
    return convId
  }

  async openConversation(convId: string): Promise<void> {
    this.set({ activeConvId: convId })
    this.markRead(convId)
    const cached = this.state.messages[convId] || []
    if (cached.length === 0 || this.historyCursor[convId] === undefined) {
      await this.loadHistory(convId, true)
    }
  }

  closeConversation() {
    this.set({ activeConvId: null })
  }

  async loadHistory(convId: string, first = false): Promise<void> {
    try {
      const res = await this.service.fetchHistory(convId, {
        cursor: first ? null : this.historyCursor[convId],
      })
      this.historyCursor[convId] = res.cursor
      this.set((s) => ({
        messages: { ...s.messages, [convId]: mergeMessages(s.messages[convId] || [], res.messages, 1000) },
        historyMore: { ...s.historyMore, [convId]: res.hasMore },
      }))
      this.scheduleCacheSave()
    } catch {
      // Không tải được lịch sử: vẫn dùng bộ đệm
    }
  }

  markRead(convId: string) {
    const list = this.state.messages[convId] || []
    const last = list[list.length - 1]
    const stamp = last ? last.ts : new Date().toISOString()
    const current = this.state.user.readAt[convId]
    if (current && current >= stamp) return
    this.updateUser((u) => ({ ...u, readAt: { ...u.readAt, [convId]: stamp } }))
  }

  dismissToast(id: string) {
    this.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  }

  // ---------------------------------------------------------------- Gửi tin

  /** Thời gian luôn tăng dần ở máy này, tránh 2 tin cùng mili giây bị đảo thứ tự */
  private nextTs(): string {
    return nextIso()
  }

  private buildMessage(convId: string, patch: Partial<ChatV2Message>): ChatV2Message {
    return {
      id: newId('m'),
      convId,
      from: this.me,
      fromName: this.meName,
      ts: this.nextTs(),
      kind: 'text',
      text: '',
      ...patch,
    }
  }

  private addLocal(message: ChatV2Message) {
    this.set((s) => ({
      messages: {
        ...s.messages,
        [message.convId]: mergeMessages(s.messages[message.convId] || [], [message]),
      },
    }))
    this.scheduleCacheSave()
  }

  private async deliverMessage(conv: ChatV2Conversation, message: ChatV2Message) {
    const run = async () => {
      this.updateMessage(message.convId, message.id, { status: 'sending' })
      try {
        await this.service.sendMessage(conv, message)
        this.updateMessage(message.convId, message.id, { status: undefined })
        this.pendingSends.delete(message.id)
      } catch {
        this.updateMessage(message.convId, message.id, { status: 'failed' })
      }
    }
    this.pendingSends.set(message.id, run)
    await run()
  }

  private updateMessage(convId: string, id: string, patch: Partial<ChatV2Message>) {
    this.set((s) => ({
      messages: {
        ...s.messages,
        [convId]: (s.messages[convId] || []).map((m) => (m.id === id ? { ...m, ...patch } : m)),
      },
    }))
  }

  /** Gửi chữ. Số điện thoại bị mã hóa thành *** TRƯỚC KHI lưu lên R2. */
  async sendText(convId: string, rawText: string): Promise<boolean> {
    const conv = this.getConversation(convId)
    const text = maskPhoneNumbers(rawText.trim()).slice(0, CHAT_LIMITS.text)
    if (!conv || !text) return false
    const message = this.buildMessage(convId, { kind: 'text', text, status: 'sending' })
    this.addLocal(message)
    this.markRead(convId)
    await this.deliverMessage(conv, message)
    this.persistConvIfNeeded()
    return true
  }

  /** Gửi ảnh / video / tệp. Trả về thông báo lỗi nếu không hợp lệ. */
  async sendAttachment(convId: string, file: File): Promise<string | null> {
    const conv = this.getConversation(convId)
    if (!conv) return 'Không tìm thấy hội thoại.'
    const invalid = validateAttachment(file)
    if (invalid) return invalid
    const kind = classifyFile(file)
    const message = this.buildMessage(convId, {
      kind,
      text: '',
      status: 'sending',
      file: { url: URL.createObjectURL(file), name: file.name, size: file.size, mime: file.type },
    })
    this.addLocal(message)
    try {
      const attachment = await this.service.uploadAttachment(convId, file)
      const sent = { ...message, file: attachment }
      this.updateMessage(convId, message.id, { file: attachment })
      await this.deliverMessage(conv, sent)
    } catch (err: any) {
      this.updateMessage(convId, message.id, { status: 'failed' })
      return err?.message || 'Không tải được tệp lên.'
    }
    this.persistConvIfNeeded()
    return null
  }

  async retry(convId: string, messageId: string): Promise<void> {
    const run = this.pendingSends.get(messageId)
    if (run) await run()
    else this.updateMessage(convId, messageId, { status: 'failed' })
  }

  /** Cuộc trò chuyện mới chỉ được lưu vào state khi đã có tin nhắn đầu tiên */
  private persistConvIfNeeded() {
    this.queueStateSave()
  }

  // ---------------------------------------------------------------- Kết bạn

  async sendFriendRequest(uid: string, name?: string): Promise<void> {
    if (uid === this.me) return
    const u = this.state.user
    if (u.friends.includes(uid) || u.outgoing.includes(uid)) return
    // Nếu họ đã gửi lời mời cho mình thì đồng ý luôn
    if (u.incoming.includes(uid)) return this.acceptFriend(uid, name)
    this.updateUser((s) => ({
      ...s,
      outgoing: [...s.outgoing, uid],
      names: name ? { ...s.names, [uid]: name } : s.names,
    }))
    try {
      await this.service.sendFriendRequest(this.me, this.meName, uid)
    } catch (err) {
      this.updateUser((s) => ({ ...s, outgoing: s.outgoing.filter((x) => x !== uid) }))
      throw err
    }
  }

  async acceptFriend(uid: string, name?: string): Promise<void> {
    this.updateUser((s) => ({
      ...s,
      friends: s.friends.includes(uid) ? s.friends : [...s.friends, uid],
      incoming: s.incoming.filter((x) => x !== uid),
      outgoing: s.outgoing.filter((x) => x !== uid),
      names: name ? { ...s.names, [uid]: name } : s.names,
    }))
    await this.service.sendFriendAccept(this.me, this.meName, uid)
  }

  declineFriend(uid: string) {
    this.updateUser((s) => ({ ...s, incoming: s.incoming.filter((x) => x !== uid) }))
  }

  // ---------------------------------------------------------------- Nhóm

  messageCountByConv(): Record<string, number> {
    const out: Record<string, number> = {}
    Object.entries(this.state.messages).forEach(([id, list]) => {
      out[id] = list.length
    })
    return out
  }

  /** Những người được phép thêm vào nhóm: đã kết bạn VÀ đã nhắn tin 1-1 */
  getGroupEligibleUids(): string[] {
    return getGroupEligibleUids(this.state.user, this.me, this.messageCountByConv())
  }

  async createGroup(name: string, memberUids: string[]): Promise<{ error?: string; convId?: string }> {
    const error = validateGroupCreation({
      name,
      memberUids,
      me: this.me,
      eligibleUids: this.getGroupEligibleUids(),
    })
    if (error) return { error }
    const members = Array.from(new Set(memberUids.filter((u) => u !== this.me)))
    const conv: ChatV2Conversation = {
      id: `g--${newId('')}`,
      type: 'group',
      name: name.trim(),
      memberIds: [this.me, ...members],
      createdBy: this.me,
      createdAt: new Date().toISOString(),
    }
    try {
      await this.service.createGroup(conv)
    } catch (err: any) {
      return { error: err?.message || 'Không tạo được nhóm, vui lòng thử lại.' }
    }
    this.updateUser((u) => ({ ...u, conversations: [...u.conversations, conv] }))
    void this.openConversation(conv.id)
    return { convId: conv.id }
  }

  /** Người được phép thêm vào nhóm: admin → mọi người trong danh bạ; người tạo → bạn bè đã nhắn tin */
  getAddableUids(conv: ChatV2Conversation, directoryUids: string[]): string[] {
    const pool = this.isAdmin ? directoryUids : this.getGroupEligibleUids()
    return pool.filter((u) => u !== this.me && !conv.memberIds.includes(u))
  }

  async addGroupMembers(
    convId: string,
    uids: string[],
    directoryUids: string[],
    names: Record<string, string> = {},
  ): Promise<{ error?: string }> {
    const conv = this.getConversation(convId)
    if (!conv || !canManageGroup(conv, this.me, this.isAdmin)) {
      return { error: 'Chỉ người tạo nhóm hoặc admin mới được thêm thành viên.' }
    }
    const error = validateAddMembers({ conv, uids, allowedUids: this.getAddableUids(conv, directoryUids) })
    if (error) return { error }
    const fresh = Array.from(new Set(uids)).filter((u) => !conv.memberIds.includes(u))
    const next: ChatV2Conversation = { ...conv, memberIds: [...conv.memberIds, ...fresh] }
    return this.commitGroupChange(conv, next, names)
  }

  async removeGroupMember(convId: string, uid: string): Promise<{ error?: string }> {
    const conv = this.getConversation(convId)
    if (!conv || !canManageGroup(conv, this.me, this.isAdmin)) {
      return { error: 'Chỉ người tạo nhóm hoặc admin mới được xóa thành viên.' }
    }
    const error = validateRemoveMember({ conv, uid })
    if (error) return { error }
    const next: ChatV2Conversation = { ...conv, memberIds: conv.memberIds.filter((m) => m !== uid) }
    return this.commitGroupChange(conv, next, {})
  }

  private async commitGroupChange(
    before: ChatV2Conversation,
    next: ChatV2Conversation,
    names: Record<string, string>,
  ): Promise<{ error?: string }> {
    try {
      await this.service.updateGroup(
        next,
        [...before.memberIds, ...next.memberIds],
        { uid: this.me, name: this.meName },
        names,
      )
    } catch (err: any) {
      return { error: err?.message || 'Không cập nhật được nhóm, vui lòng thử lại.' }
    }
    this.updateUser((u) => ({
      ...u,
      conversations: u.conversations.map((c) => (c.id === next.id ? next : c)),
      names: { ...u.names, ...names },
    }))
    return {}
  }

  // ---------------------------------------------------------------- Truy vấn

  /** Tên hiển thị của một người theo thông tin đã biết */
  nameOf(uid: string, directory?: Record<string, string>): string {
    return directory?.[uid] || this.state.user.names[uid] || 'Đồng nghiệp'
  }
}

// ------------------------------------------------------------------ Selectors thuần

export function selectUnreadByConv(s: ChatV2State, me: string): Record<string, number> {
  const out: Record<string, number> = {}
  Object.entries(s.messages).forEach(([convId, list]) => {
    const n = countUnread(list, me, s.user.readAt[convId])
    if (n > 0) out[convId] = n
  })
  return out
}

export function selectTotalUnread(s: ChatV2State, me: string): number {
  return Object.values(selectUnreadByConv(s, me)).reduce((a, b) => a + b, 0)
}

export function selectPendingFriendRequests(s: ChatV2State): number {
  return s.user.incoming.length
}

export function directPartner(conv: ChatV2Conversation, me: string): string {
  return otherMemberOfDirect(conv, me)
}
