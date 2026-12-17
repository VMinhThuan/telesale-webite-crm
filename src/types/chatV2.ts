/**
 * Chat V2 — kiểu dữ liệu & quy tắc nghiệp vụ thuần (không phụ thuộc React / mạng)
 *
 * Toàn bộ nội dung chat lưu trên Cloudflare R2 (không dùng API chat của ERP):
 *   chat-v2/{erp}/convs/{convId}/meta.json              thông tin nhóm (chỉ nhóm)
 *   chat-v2/{erp}/convs/{convId}/msgs/{ts}-{id}.json    mỗi tin nhắn 1 file bất biến (không bao giờ ghi đè)
 *   chat-v2/{erp}/inbox/{uid}/{ts}-{id}.json            sự kiện gửi tới từng người nhận (tin nhắn, kết bạn, mời nhóm)
 *   chat-v2/{erp}/doorbell/{uid}.json                   "chuông cửa": đổi nội dung mỗi khi có sự kiện mới
 *   chat-v2/{erp}/users/{uid}/state.json                bạn bè, danh sách hội thoại, mốc đã đọc (chỉ chủ tài khoản ghi)
 *   chat-v2/{erp}/files/{convId}/{ts}-{id}-{tên}        ảnh, video, tệp đính kèm
 */
import { ErpSource } from './api'

// ---------------------------------------------------------------- Kiểu dữ liệu

export type ChatMessageKind = 'text' | 'image' | 'video' | 'file'

export interface ChatAttachment {
  url: string
  name: string
  size: number
  mime: string
}

export interface ChatV2Message {
  id: string
  convId: string
  /** uid người gửi (xem toUid) */
  from: string
  fromName: string
  /** ISO time */
  ts: string
  kind: ChatMessageKind
  /** Nội dung chữ — đã mã hóa số điện thoại trước khi lưu */
  text: string
  file?: ChatAttachment
  /** Chỉ dùng ở máy người gửi, không lưu lên R2 */
  status?: 'sending' | 'failed'
}

export type ChatConvType = 'direct' | 'group'

export interface ChatV2Conversation {
  id: string
  type: ChatConvType
  /** Nhóm: tên nhóm. Chat 1-1: để trống, lấy theo người còn lại */
  name?: string
  /** uid mọi thành viên, gồm cả mình */
  memberIds: string[]
  /** Nhóm: người tạo */
  createdBy?: string
  createdAt: string
}

export type ChatInboxEvent =
  | {
      kind: 'message'
      id: string
      ts: string
      from: string
      message: ChatV2Message
      /** Có khi là nhóm (để người nhận dựng được hội thoại nếu chưa có) */
      conv?: ChatV2Conversation
    }
  | { kind: 'friend_request'; id: string; ts: string; from: string; fromName: string }
  | { kind: 'friend_accept'; id: string; ts: string; from: string; fromName: string }
  | { kind: 'group_created'; id: string; ts: string; from: string; conv: ChatV2Conversation }
  /** Thêm / xóa thành viên: gửi cho cả người cũ lẫn người mới. Ai không còn trong memberIds thì bị gỡ khỏi nhóm. */
  | {
      kind: 'group_updated'
      id: string
      ts: string
      from: string
      fromName: string
      conv: ChatV2Conversation
      /** uid → tên, để hiển thị thành viên mới khi danh bạ ERP chưa có */
      names?: Record<string, string>
    }

export interface ChatV2UserState {
  version: 1
  updatedAt: string
  /** Bạn bè đã chấp nhận (2 chiều) */
  friends: string[]
  /** Lời mời kết bạn đến mình, chờ trả lời */
  incoming: string[]
  /** Lời mời mình đã gửi, chờ trả lời */
  outgoing: string[]
  conversations: ChatV2Conversation[]
  /** convId → ISO time mình đã đọc tới */
  readAt: Record<string, string>
  /** uid → tên hiển thị đã biết (để hiển thị khi danh bạ ERP chưa tải) */
  names: Record<string, string>
}

export const emptyUserState = (): ChatV2UserState => ({
  version: 1,
  updatedAt: new Date(0).toISOString(),
  friends: [],
  incoming: [],
  outgoing: [],
  conversations: [],
  readAt: {},
  names: {},
})

// ---------------------------------------------------------------- Giới hạn

export const CHAT_LIMITS = {
  text: 4000,
  image: 10 * 1024 * 1024,
  video: 50 * 1024 * 1024,
  file: 25 * 1024 * 1024,
  /** số người tối đa trong nhóm (gồm người tạo) */
  groupMembers: 30,
  groupName: 60,
  /** số tin tối đa lưu đệm trên máy cho mỗi hội thoại */
  cachePerConv: 300,
} as const

/** Ít nhất bao nhiêu người ngoài người tạo thì mới tạo được nhóm */
export const MIN_GROUP_MEMBERS_EXCLUDING_CREATOR = 1

// ---------------------------------------------------------------- Định danh

/** uid duy nhất trong cả hệ thống: ERP + id người dùng (id mỗi ERP độc lập) */
export function toUid(erp: ErpSource, id: string | number): string {
  return `${erp}_${String(id).trim()}`
}

/** id người dùng gốc của ERP từ uid */
export function fromUid(uid: string): string {
  const i = uid.indexOf('_')
  return i >= 0 ? uid.slice(i + 1) : uid
}

/** id hội thoại 1-1 cố định theo cặp người (không phụ thuộc ai nhắn trước) */
export function directConvId(a: string, b: string): string {
  return `d--${[a, b].sort().join('--')}`
}

export function isDirectConvId(id: string): boolean {
  return id.startsWith('d--')
}

/** uid người còn lại trong hội thoại 1-1 */
export function otherMemberOfDirect(conv: Pick<ChatV2Conversation, 'memberIds'>, me: string): string {
  return conv.memberIds.find((m) => m !== me) || me
}

export function newId(prefix = 'm'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12)
  return `${prefix}${rand}`
}

// ---------------------------------------------------------------- Mã hóa số điện thoại

/**
 * Số điện thoại Việt Nam: bắt đầu bằng 0 / 84 / +84, theo sau 9–10 chữ số,
 * cho phép ngăn cách bằng khoảng trắng, dấu chấm hoặc gạch ngang (0912 345 678, 091.234.5678, +84-912-345-678).
 */
const PHONE_PATTERN = /(?<![\d])(?:\+?84|0)(?:[\s.-]?\d){9,10}(?!\d)/g

export const PHONE_MASK = '***'

/** Thay mọi dãy số giống số điện thoại bằng *** */
export function maskPhoneNumbers(text: string): string {
  if (!text) return text
  return text.replace(PHONE_PATTERN, PHONE_MASK)
}

// ---------------------------------------------------------------- Tệp đính kèm

export function classifyFile(file: { type?: string; name?: string }): ChatMessageKind {
  const mime = (file.type || '').toLowerCase()
  const name = (file.name || '').toLowerCase()
  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp)$/.test(name)) return 'image'
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/.test(name)) return 'video'
  return 'file'
}

/** Trả về thông báo lỗi nếu tệp vượt giới hạn, ngược lại null */
export function validateAttachment(file: { size: number; type?: string; name?: string }): string | null {
  const kind = classifyFile(file)
  const limit = CHAT_LIMITS[kind]
  if (file.size <= 0) return 'Tệp trống, không thể gửi.'
  if (file.size > limit) {
    const mb = Math.round(limit / (1024 * 1024))
    const label = kind === 'image' ? 'Ảnh' : kind === 'video' ? 'Video' : 'Tệp'
    return `${label} vượt quá ${mb} MB, vui lòng chọn tệp nhỏ hơn.`
  }
  return null
}

export function safeFileName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(-80)
  return base || 'file'
}

// ---------------------------------------------------------------- Nhóm: quy tắc kết nối

/**
 * Quy tắc tạo nhóm: chỉ được thêm người mà mình ĐÃ KẾT BẠN (2 chiều)
 * VÀ ĐÃ CÓ HỘI THOẠI 1-1 với ít nhất 1 tin nhắn.
 */
export function getGroupEligibleUids(
  state: Pick<ChatV2UserState, 'friends'>,
  me: string,
  messageCountByConv: Record<string, number>,
): string[] {
  return state.friends.filter(
    (uid) => uid !== me && (messageCountByConv[directConvId(me, uid)] || 0) > 0,
  )
}

export function validateGroupCreation(args: {
  name: string
  memberUids: string[]
  me: string
  eligibleUids: string[]
}): string | null {
  const name = args.name.trim()
  if (!name) return 'Vui lòng nhập tên nhóm.'
  if (name.length > CHAT_LIMITS.groupName) {
    return `Tên nhóm tối đa ${CHAT_LIMITS.groupName} ký tự.`
  }
  const members = Array.from(new Set(args.memberUids.filter((u) => u !== args.me)))
  if (members.length < MIN_GROUP_MEMBERS_EXCLUDING_CREATOR) {
    return 'Vui lòng chọn ít nhất 1 thành viên để tạo nhóm.'
  }
  if (members.length + 1 > CHAT_LIMITS.groupMembers) {
    return `Nhóm tối đa ${CHAT_LIMITS.groupMembers} thành viên.`
  }
  const eligible = new Set(args.eligibleUids)
  if (members.some((m) => !eligible.has(m))) {
    return 'Chỉ có thể thêm người đã kết bạn và đã nhắn tin với bạn vào nhóm.'
  }
  return null
}

/** Chỉ người tạo nhóm hoặc admin được thêm / xóa thành viên */
export function canManageGroup(
  conv: Pick<ChatV2Conversation, 'type' | 'createdBy'> | null | undefined,
  me: string,
  isAdmin: boolean,
): boolean {
  if (!conv || conv.type !== 'group') return false
  return isAdmin || conv.createdBy === me
}

export function validateAddMembers(args: {
  conv: Pick<ChatV2Conversation, 'memberIds'>
  uids: string[]
  allowedUids: string[]
}): string | null {
  const fresh = Array.from(new Set(args.uids)).filter((u) => !args.conv.memberIds.includes(u))
  if (fresh.length === 0) return 'Vui lòng chọn ít nhất 1 người để thêm.'
  if (args.conv.memberIds.length + fresh.length > CHAT_LIMITS.groupMembers) {
    return `Nhóm tối đa ${CHAT_LIMITS.groupMembers} thành viên.`
  }
  const allowed = new Set(args.allowedUids)
  if (fresh.some((u) => !allowed.has(u))) {
    return 'Chỉ có thể thêm người đã kết bạn và đã nhắn tin với bạn vào nhóm.'
  }
  return null
}

export function validateRemoveMember(args: {
  conv: Pick<ChatV2Conversation, 'memberIds' | 'createdBy'>
  uid: string
}): string | null {
  if (!args.conv.memberIds.includes(args.uid)) return 'Người này không còn trong nhóm.'
  if (args.uid === args.conv.createdBy) return 'Không thể xóa người tạo nhóm.'
  if (args.conv.memberIds.length <= 2) return 'Nhóm cần có ít nhất 2 thành viên.'
  return null
}

/** Tin chứa tệp đã chia sẻ trong hội thoại, mới nhất trước */
export function sharedFilesOf(messages: ChatV2Message[]): {
  media: ChatV2Message[]
  files: ChatV2Message[]
} {
  const withFile = messages.filter((m) => m.file && m.status !== 'failed').slice().reverse()
  return {
    media: withFile.filter((m) => m.kind === 'image' || m.kind === 'video'),
    files: withFile.filter((m) => m.kind === 'file'),
  }
}

// ---------------------------------------------------------------- Hiển thị

/** Nội dung xem trước ở danh sách hội thoại / thông báo */
export function messagePreview(m: Pick<ChatV2Message, 'kind' | 'text' | 'file'>): string {
  switch (m.kind) {
    case 'image':
      return '🖼 Đã gửi một ảnh'
    case 'video':
      return '🎬 Đã gửi một video'
    case 'file':
      return `📎 ${m.file?.name || 'Đã gửi một tệp'}`
    default:
      return maskPhoneNumbers(m.text).replace(/\s+/g, ' ').trim().slice(0, 120)
  }
}

/** Sắp xếp tin nhắn tăng dần theo thời gian, ổn định theo id */
export function compareMessages(a: ChatV2Message, b: ChatV2Message): number {
  if (a.ts !== b.ts) return a.ts < b.ts ? -1 : 1
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

/** Thêm tin vào danh sách, bỏ trùng theo id, giữ thứ tự thời gian và giới hạn bộ nhớ đệm */
export function mergeMessages(
  existing: ChatV2Message[],
  incoming: ChatV2Message[],
  cap: number = CHAT_LIMITS.cachePerConv,
): ChatV2Message[] {
  const byId = new Map<string, ChatV2Message>()
  existing.forEach((m) => byId.set(m.id, m))
  // Tin nhận từ máy chủ (không có status) ghi đè bản "đang gửi" cùng id
  incoming.forEach((m) => byId.set(m.id, { ...byId.get(m.id), ...m }))
  const merged = Array.from(byId.values()).sort(compareMessages)
  return merged.length > cap ? merged.slice(merged.length - cap) : merged
}

export function countUnread(
  messages: ChatV2Message[],
  me: string,
  readAt: string | undefined,
): number {
  return messages.filter((m) => m.from !== me && (!readAt || m.ts > readAt)).length
}
