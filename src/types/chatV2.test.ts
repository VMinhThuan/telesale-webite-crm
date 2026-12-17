import { describe, expect, it } from 'vitest'
import {
  classifyFile,
  countUnread,
  directConvId,
  getGroupEligibleUids,
  maskPhoneNumbers,
  mergeMessages,
  validateAttachment,
  validateGroupCreation,
  canManageGroup,
  validateAddMembers,
  validateRemoveMember,
  sharedFilesOf,
  ChatV2Message,
} from './chatV2'

describe('maskPhoneNumbers', () => {
  it.each([
    ['0912345678', '***'],
    ['gọi 0912 345 678 nhé', 'gọi *** nhé'],
    ['091.234.5678', '***'],
    ['091-234-5678', '***'],
    ['+84912345678', '***'],
    ['+84 912 345 678', '***'],
    ['84912345678', '***'],
    ['0286 123 4567', '***'],
    ['a 0912345678, b 0987654321', 'a ***, b ***'],
  ])('mã hóa %s', (input, expected) => {
    expect(maskPhoneNumbers(input)).toBe(expected)
  })

  it.each([
    'đơn 12345',
    'mã 20261217',
    'tổng 1.500.000đ',
    '2026-12-17 10:30',
    'đơn hàng 123456789012345678',
    'xin chào',
    '',
  ])('không đụng tới "%s"', (input) => {
    expect(maskPhoneNumbers(input)).toBe(input)
  })
})

describe('định danh', () => {
  it('id hội thoại 1-1 không phụ thuộc thứ tự', () => {
    expect(directConvId('x_1', 'x_2')).toBe(directConvId('x_2', 'x_1'))
  })
})

describe('tệp đính kèm', () => {
  it('phân loại', () => {
    expect(classifyFile({ type: 'image/png', name: 'a' })).toBe('image')
    expect(classifyFile({ type: '', name: 'a.JPG' })).toBe('image')
    expect(classifyFile({ type: 'video/mp4', name: 'a' })).toBe('video')
    expect(classifyFile({ type: 'application/pdf', name: 'a.pdf' })).toBe('file')
  })
  it('giới hạn dung lượng theo loại', () => {
    expect(validateAttachment({ size: 11 * 1024 * 1024, type: 'image/png' })).toMatch(/Ảnh vượt quá 10 MB/)
    expect(validateAttachment({ size: 40 * 1024 * 1024, type: 'video/mp4' })).toBeNull()
    expect(validateAttachment({ size: 51 * 1024 * 1024, type: 'video/mp4' })).toMatch(/Video vượt quá 50 MB/)
    expect(validateAttachment({ size: 26 * 1024 * 1024, name: 'a.zip' })).toMatch(/Tệp vượt quá 25 MB/)
    expect(validateAttachment({ size: 0, name: 'a.zip' })).toMatch(/trống/)
  })
})

describe('quy tắc tạo nhóm', () => {
  const me = 'e_1'
  it('chỉ bạn bè đã nhắn tin mới đủ điều kiện', () => {
    const state = { friends: ['e_2', 'e_3', 'e_4'] }
    const counts = { [directConvId(me, 'e_2')]: 3, [directConvId(me, 'e_3')]: 0 }
    expect(getGroupEligibleUids(state, me, counts)).toEqual(['e_2'])
  })
  it('validate', () => {
    const eligible = ['e_2', 'e_3']
    expect(validateGroupCreation({ name: '', memberUids: ['e_2'], me, eligibleUids: eligible })).toMatch(/tên nhóm/)
    expect(validateGroupCreation({ name: 'x'.repeat(61), memberUids: ['e_2'], me, eligibleUids: eligible })).toMatch(/tối đa 60/)
    expect(validateGroupCreation({ name: 'A', memberUids: [], me, eligibleUids: eligible })).toMatch(/ít nhất 1/)
    expect(validateGroupCreation({ name: 'A', memberUids: [me], me, eligibleUids: eligible })).toMatch(/ít nhất 1/)
    expect(validateGroupCreation({ name: 'A', memberUids: ['e_9'], me, eligibleUids: eligible })).toMatch(/đã kết bạn/)
    expect(validateGroupCreation({ name: 'A', memberUids: ['e_2', 'e_3'], me, eligibleUids: eligible })).toBeNull()
  })
})

describe('tin nhắn', () => {
  const m = (id: string, ts: string, from = 'x', extra: Partial<ChatV2Message> = {}): ChatV2Message => ({
    id, convId: 'c', from, fromName: from, ts, kind: 'text', text: id, ...extra,
  })
  it('gộp, bỏ trùng, sắp xếp, tin từ máy chủ ghi đè bản đang gửi', () => {
    const merged = mergeMessages(
      [m('b', '2026-01-01T00:00:02Z', 'me', { status: 'sending' }), m('a', '2026-01-01T00:00:01Z')],
      [m('b', '2026-01-01T00:00:02Z', 'me', { status: undefined }), m('c', '2026-01-01T00:00:03Z')],
    )
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c'])
    expect(merged[1].status).toBeUndefined()
  })
  it('giới hạn bộ nhớ đệm giữ tin mới nhất', () => {
    const many = Array.from({ length: 10 }, (_, i) => m(`m${i}`, `2026-01-01T00:00:0${i}Z`))
    expect(mergeMessages([], many, 3).map((x) => x.id)).toEqual(['m7', 'm8', 'm9'])
  })
  it('đếm chưa đọc: bỏ tin của mình và tin trước mốc đã đọc', () => {
    const list = [m('1', '2026-01-01T00:00:01Z'), m('2', '2026-01-01T00:00:02Z', 'me'), m('3', '2026-01-01T00:00:03Z')]
    expect(countUnread(list, 'me', undefined)).toBe(2)
    expect(countUnread(list, 'me', '2026-01-01T00:00:01Z')).toBe(1)
  })
})

describe('quản lý nhóm', () => {
  const group = { type: 'group' as const, createdBy: 'e_1', memberIds: ['e_1', 'e_2', 'e_3'] }
  it('chỉ người tạo hoặc admin', () => {
    expect(canManageGroup(group, 'e_1', false)).toBe(true)
    expect(canManageGroup(group, 'e_2', false)).toBe(false)
    expect(canManageGroup(group, 'e_2', true)).toBe(true)
    expect(canManageGroup({ type: 'direct' as const }, 'e_1', true)).toBe(false)
    expect(canManageGroup(null, 'e_1', true)).toBe(false)
  })
  it('validate thêm', () => {
    expect(validateAddMembers({ conv: group, uids: [], allowedUids: ['e_4'] })).toMatch(/ít nhất 1/)
    expect(validateAddMembers({ conv: group, uids: ['e_2'], allowedUids: ['e_2'] })).toMatch(/ít nhất 1/)
    expect(validateAddMembers({ conv: group, uids: ['e_9'], allowedUids: ['e_4'] })).toMatch(/đã kết bạn/)
    expect(validateAddMembers({ conv: group, uids: ['e_4'], allowedUids: ['e_4'] })).toBeNull()
    const full = { memberIds: Array.from({ length: 30 }, (_, i) => `e_${i}`) }
    expect(validateAddMembers({ conv: full, uids: ['x'], allowedUids: ['x'] })).toMatch(/tối đa 30/)
  })
  it('validate xóa', () => {
    expect(validateRemoveMember({ conv: group, uid: 'e_1' })).toMatch(/người tạo/)
    expect(validateRemoveMember({ conv: group, uid: 'e_9' })).toMatch(/không còn trong nhóm/)
    expect(validateRemoveMember({ conv: { ...group, memberIds: ['e_1', 'e_2'] }, uid: 'e_2' })).toMatch(/ít nhất 2/)
    expect(validateRemoveMember({ conv: group, uid: 'e_2' })).toBeNull()
  })
  it('tệp đã chia sẻ: tách ảnh/video và tệp, mới nhất trước, bỏ tin gửi lỗi', () => {
    const f = (id: string, kind: any, status?: any): ChatV2Message => ({
      id, convId: 'c', from: 'x', fromName: 'x', ts: `2026-01-01T00:00:0${id}Z`, kind, text: '',
      file: { url: 'u', name: id, size: 1, mime: '' }, status,
    })
    const out = sharedFilesOf([
      f('1', 'image'), f('2', 'file'), f('3', 'video'), f('4', 'file', 'failed'),
      { id: '5', convId: 'c', from: 'x', fromName: 'x', ts: '2026-01-01T00:00:05Z', kind: 'text', text: 'hi' },
    ])
    expect(out.media.map((m) => m.id)).toEqual(['3', '1'])
    expect(out.files.map((m) => m.id)).toEqual(['2'])
  })
})
