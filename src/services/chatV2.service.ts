import { ErpSource } from '../types/api'
import {
  ChatAttachment,
  ChatInboxEvent,
  ChatV2Conversation,
  ChatV2Message,
  ChatV2UserState,
  emptyUserState,
  newId,
  safeFileName,
} from '../types/chatV2'
import { ChatStorage, getChatStorage } from './chatV2.storage'

const MAX_TS = 9_999_999_999_999

let lastStamp = 0
/**
 * Mốc thời gian (ms) luôn tăng dần trong một máy: mọi sự kiện / tin nhắn do máy này tạo ra
 * có thứ tự đúng ngay cả khi nhiều thao tác xảy ra trong cùng một mili giây.
 */
export function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1)
  return lastStamp
}
export const nextIso = (): string => new Date(nextStamp()).toISOString()
const pad = (n: number) => String(n).padStart(13, '0')

/** Tiền tố key sắp xếp tăng dần theo thời gian (dùng cho hộp thư đến) */
export const ascKey = (ms: number) => pad(ms)
/** Tiền tố key sắp xếp GIẢM dần theo thời gian: LIST trả tin mới nhất trước (dùng cho lịch sử hội thoại) */
export const descKey = (ms: number) => pad(MAX_TS - ms)

export interface InboxBatch {
  events: ChatInboxEvent[]
  /** key lớn nhất đã thấy — truyền lại cho lần sau */
  cursor: string | null
  /** mọi key vừa liệt kê (kể cả key đã bỏ qua) để engine nhớ là đã xử lý */
  keys: string[]
}

/**
 * Độ lùi an toàn khi liệt kê hộp thư: key sắp theo GIỜ MÁY NGƯỜI GỬI nên có thể xen kẽ
 * (lệch đồng hồ, cùng mili giây). Liệt kê lùi lại một đoạn rồi bỏ qua key đã xử lý.
 */
export const INBOX_LOOKBACK_MS = 5 * 60 * 1000

function shiftCursor(prefix: string, cursor: string, deltaMs: number): string {
  const digits = cursor.slice(prefix.length, prefix.length + 13)
  const ms = Number(digits)
  if (!Number.isFinite(ms)) return cursor
  return `${prefix}${pad(Math.max(0, ms + deltaMs))}`
}

/**
 * Thao tác dữ liệu Chat V2 trên R2.
 *
 * Nguyên tắc chống ghi đè (R2 không có "thêm vào cuối file" nguyên tử):
 *  - Mỗi tin nhắn / sự kiện là MỘT file riêng, không bao giờ sửa → nhiều người gửi cùng lúc không mất tin.
 *  - File có thể sửa (state, meta nhóm) chỉ có MỘT người ghi.
 *  - "Chuông cửa" chỉ là tín hiệu để người nhận biết cần liệt kê hộp thư; ghi chồng nhau vẫn không làm mất sự kiện.
 */
export class ChatV2Service {
  constructor(
    private readonly erp: ErpSource,
    private readonly storage: ChatStorage = getChatStorage(),
  ) {}

  private get root() {
    return `chat-v2/${this.erp}`
  }

  private inboxPrefix(uid: string) {
    return `${this.root}/inbox/${uid}/`
  }
  private doorbellKey(uid: string) {
    return `${this.root}/doorbell/${uid}.json`
  }
  private stateKey(uid: string) {
    return `${this.root}/users/${uid}/state.json`
  }
  private msgsPrefix(convId: string) {
    return `${this.root}/convs/${convId}/msgs/`
  }
  private metaKey(convId: string) {
    return `${this.root}/convs/${convId}/meta.json`
  }

  // ------------------------------------------------------------ Trạng thái người dùng

  async getState(uid: string): Promise<ChatV2UserState> {
    const raw = await this.storage.getJson<Partial<ChatV2UserState>>(this.stateKey(uid))
    return { ...emptyUserState(), ...(raw || {}) } as ChatV2UserState
  }

  async saveState(uid: string, state: ChatV2UserState): Promise<void> {
    await this.storage.putJson(this.stateKey(uid), { ...state, updatedAt: new Date().toISOString() })
  }

  // ------------------------------------------------------------ Chuông cửa & hộp thư

  async ring(uid: string): Promise<void> {
    await this.storage.putJson(this.doorbellKey(uid), { t: `${Date.now()}-${newId('')}` })
  }

  async readDoorbell(uid: string): Promise<string | null> {
    const v = await this.storage.getJson<{ t: string }>(this.doorbellKey(uid))
    return v?.t ?? null
  }

  /** Gửi một sự kiện vào hộp thư của người nhận rồi bấm chuông */
  async deliver(toUid: string, event: ChatInboxEvent): Promise<void> {
    await this.storage.putJson(`${this.inboxPrefix(toUid)}${ascKey(Date.parse(event.ts))}-${event.id}.json`, event)
    await this.ring(toUid)
  }

  /**
   * Đọc sự kiện mới trong hộp thư. `skip` là các key đã xử lý (không tải lại nội dung).
   */
  async fetchInbox(
    uid: string,
    cursor: string | null,
    skip: ReadonlySet<string> = new Set(),
    max = 200,
  ): Promise<InboxBatch> {
    const prefix = this.inboxPrefix(uid)
    const keys = await this.storage.list(prefix, {
      startAfter: cursor ? shiftCursor(prefix, cursor, -INBOX_LOOKBACK_MS) : undefined,
      max,
    })
    if (keys.length === 0) return { events: [], cursor, keys: [] }
    const fresh = keys.filter((k) => !skip.has(k))
    const loaded = await Promise.all(
      fresh.map((k) => this.storage.getJson<ChatInboxEvent>(k).catch(() => null)),
    )
    const last = keys[keys.length - 1]
    return {
      events: loaded.filter((e): e is ChatInboxEvent => Boolean(e)),
      cursor: !cursor || last > cursor ? last : cursor,
      keys,
    }
  }

  // ------------------------------------------------------------ Tin nhắn

  /**
   * Lưu tin vào lịch sử hội thoại, rồi chuyển tới hộp thư từng người nhận.
   * Ném lỗi nếu không lưu được tin (để giao diện đánh dấu "gửi lỗi" và cho thử lại).
   */
  async sendMessage(conv: ChatV2Conversation, message: ChatV2Message): Promise<void> {
    const stored: ChatV2Message = { ...message }
    delete stored.status
    await this.storage.putJson(
      `${this.msgsPrefix(conv.id)}${descKey(Date.parse(message.ts))}-${message.id}.json`,
      stored,
    )

    const recipients = conv.memberIds.filter((m) => m !== message.from)
    const results = await Promise.allSettled(
      recipients.map((uid) =>
        this.deliver(uid, {
          kind: 'message',
          id: message.id,
          ts: message.ts,
          from: message.from,
          message: stored,
          conv: conv.type === 'group' ? conv : undefined,
        }),
      ),
    )
    if (results.length > 0 && results.every((r) => r.status === 'rejected')) {
      throw new Error('Không gửi được tin tới người nhận. Vui lòng thử lại.')
    }
  }

  /** Lịch sử: trả về tin mới nhất trước; truyền cursor để lấy trang cũ hơn */
  async fetchHistory(
    convId: string,
    opts: { cursor?: string | null; limit?: number } = {},
  ): Promise<{ messages: ChatV2Message[]; cursor: string | null; hasMore: boolean }> {
    const limit = opts.limit ?? 40
    const keys = await this.storage.list(this.msgsPrefix(convId), {
      startAfter: opts.cursor || undefined,
      max: limit + 1,
    })
    const page = keys.slice(0, limit)
    const loaded = await Promise.all(
      page.map((k) => this.storage.getJson<ChatV2Message>(k).catch(() => null)),
    )
    return {
      messages: loaded.filter((m): m is ChatV2Message => Boolean(m)),
      cursor: page.length ? page[page.length - 1] : (opts.cursor ?? null),
      hasMore: keys.length > limit,
    }
  }

  // ------------------------------------------------------------ Kết bạn

  async sendFriendRequest(from: string, fromName: string, to: string): Promise<void> {
    await this.deliver(to, {
      kind: 'friend_request',
      id: newId('fr'),
      ts: nextIso(),
      from,
      fromName,
    })
  }

  async sendFriendAccept(from: string, fromName: string, to: string): Promise<void> {
    await this.deliver(to, {
      kind: 'friend_accept',
      id: newId('fa'),
      ts: nextIso(),
      from,
      fromName,
    })
  }

  // ------------------------------------------------------------ Nhóm

  async createGroup(conv: ChatV2Conversation): Promise<void> {
    await this.storage.putJson(this.metaKey(conv.id), conv)
    await Promise.allSettled(
      conv.memberIds
        .filter((m) => m !== conv.createdBy)
        .map((uid) =>
          this.deliver(uid, {
            kind: 'group_created',
            id: newId('gc'),
            ts: nextIso(),
            from: conv.createdBy || '',
            conv,
          }),
        ),
    )
  }

  /** Lưu nhóm đã đổi thành viên và báo cho cả người cũ lẫn người mới */
  async updateGroup(
    conv: ChatV2Conversation,
    notifyUids: string[],
    by: { uid: string; name: string },
    names: Record<string, string> = {},
  ): Promise<void> {
    await this.storage.putJson(this.metaKey(conv.id), conv)
    const ts = nextIso()
    await Promise.allSettled(
      Array.from(new Set(notifyUids))
        .filter((u) => u !== by.uid)
        .map((uid) =>
          this.deliver(uid, {
            kind: 'group_updated',
            id: newId('gu'),
            ts,
            from: by.uid,
            fromName: by.name,
            conv,
            names,
          }),
        ),
    )
  }

  async getGroupMeta(convId: string): Promise<ChatV2Conversation | null> {
    return this.storage.getJson<ChatV2Conversation>(this.metaKey(convId))
  }

  // ------------------------------------------------------------ Tệp

  async uploadAttachment(convId: string, file: File): Promise<ChatAttachment> {
    const key = `${this.root}/files/${convId}/${Date.now()}-${newId('')}-${safeFileName(file.name)}`
    const url = await this.storage.putFile(key, file, file.type)
    return { url, name: file.name, size: file.size, mime: file.type || 'application/octet-stream' }
  }
}
