import { ChatV2Conversation, ChatV2Message, directConvId, fromUid, messagePreview, otherMemberOfDirect } from '../../types/chatV2'
import { ChatDirectoryUser } from '../../hooks/useChatV2'

/** Chuẩn hóa để tìm kiếm không phân biệt dấu/hoa thường */
export function normalizeSearch(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
}

export function getInitials(name: string): string {
  const words = (name || '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'U'
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return (words[0][0] + words[words.length - 1][0]).toUpperCase()
}

const TONES = ['blue', 'green', 'amber', 'purple', 'rose']
export function toneFor(seed: string): string {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0
  return TONES[h % TONES.length]
}

export interface ConvView {
  id: string
  isGroup: boolean
  title: string
  subtitle: string
  tone: string
  partnerUid?: string
}

export function describeConversation(
  conv: ChatV2Conversation,
  me: string,
  byUid: Record<string, ChatDirectoryUser>,
  names: Record<string, string>,
): ConvView {
  if (conv.type === 'group') {
    return {
      id: conv.id,
      isGroup: true,
      title: conv.name || 'Nhóm chat',
      subtitle: `${conv.memberIds.length} thành viên`,
      tone: 'group',
    }
  }
  const partner = otherMemberOfDirect(conv, me)
  const dir = byUid[partner]
  const title = dir?.name || names[partner] || `Nhân viên #${fromUid(partner)}`
  return {
    id: conv.id,
    isGroup: false,
    title,
    subtitle: dir?.chucVu || dir?.department || '',
    tone: toneFor(partner),
    partnerUid: partner,
  }
}

export function lastMessageOf(list: ChatV2Message[] | undefined): ChatV2Message | undefined {
  return list && list.length > 0 ? list[list.length - 1] : undefined
}

export function previewOf(m: ChatV2Message | undefined, me: string, isGroup: boolean): string {
  if (!m) return 'Chưa có tin nhắn'
  const body = messagePreview(m)
  if (m.from === me) return `Bạn: ${body}`
  return isGroup ? `${m.fromName}: ${body}` : body
}

const pad2 = (n: number) => String(n).padStart(2, '0')

export function formatClock(ts: string): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function dayKey(ts: string): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function dayLabel(ts: string, now: Date = new Date()): string {
  const key = dayKey(ts)
  if (key === dayKey(now.toISOString())) return 'Hôm nay'
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (key === dayKey(y.toISOString())) return 'Hôm qua'
  const d = new Date(ts)
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`
}

/** Thời gian ngắn cho danh sách hội thoại */
export function listTime(ts: string, now: Date = new Date()): string {
  const key = dayKey(ts)
  if (key === dayKey(now.toISOString())) return formatClock(ts)
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (key === dayKey(y.toISOString())) return 'Hôm qua'
  const d = new Date(ts)
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export { directConvId }
